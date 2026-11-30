// End-to-end flow against the local server using the in-memory store.
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.LINE_CHANNEL_ID;
  process.env.FREE_AUCTIONS_PER_MONTH = '2'; process.env.PLANS_OPEN = '0';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

async function login(name) {
  const r = await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' });
  assert.strictEqual(r.status, 302);
  return r.headers.get('set-cookie').split(';')[0];
}
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: await r.json().catch(() => null), res: r };
};
// 1x1 jpeg-typed data URL (content is not decoded by the server until served)
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

test('full auction flow: create, bid, close, pay, confirm, ship', async () => {
  const seller = await login('ศิลปิน');
  const buyer = await login('ผู้ซื้อ');
  const rival = await login('คู่แข่ง');

  // creating before setting PromptPay fails
  let r = await call(seller, 'POST', '/api/auctions', { title: 'ผลงาน', startPrice: 400, endsAt: Date.now() + 3_600_000, images: [IMG] });
  assert.strictEqual(r.status, 400);

  r = await call(seller, 'POST', '/api/me', { sellerName: 'ร้านทดสอบ', promptpay: '0812345678' });
  assert.strictEqual(r.status, 200);

  r = await call(seller, 'POST', '/api/auctions', { title: 'A Little Ocean World', desc: 'x', startPrice: 405, endsAt: Date.now() + 3_600_000, images: [IMG] });
  assert.strictEqual(r.status, 400, 'start price must end in 0');

  r = await call(seller, 'POST', '/api/auctions', { title: 'A Little Ocean World', desc: 'x', startPrice: 400, endsAt: Date.now() + 3_600_000, images: [IMG] });
  assert.strictEqual(r.status, 201);
  const id = r.json.id;

  // photo is served publicly, slip is not
  const img = await fetch(`${base}/api/img?id=${id}&n=0`);
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
  assert.strictEqual((await fetch(`${base}/api/img?id=${id}&slip=1`)).status, 403);

  // bidding rules over HTTP
  assert.strictEqual((await call(null, 'POST', `/api/auctions/${id}/bid`, { amount: 400 })).status, 401);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/bid`, { amount: 400 })).status, 400);
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 455 })).status, 400);
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 400 })).status, 200);
  assert.strictEqual((await call(rival, 'POST', `/api/auctions/${id}/bid`, { amount: 450 })).status, 200);
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 500 })).status, 200);

  // concurrent identical bids: exactly one wins
  const [x, y] = await Promise.all([
    call(rival, 'POST', `/api/auctions/${id}/bid`, { amount: 600 }),
    call(rival, 'POST', `/api/auctions/${id}/bid`, { amount: 600 }),
  ]);
  assert.deepStrictEqual([x.status, y.status].sort(), [200, 400]);

  // public view hides user ids and payment info
  r = await call(null, 'GET', `/api/auctions/${id}`);
  assert.strictEqual(r.json.current, 600);
  assert.ok(!JSON.stringify(r.json).includes('dev:'));
  assert.strictEqual(r.json.payment, undefined);

  // force the auction to end
  const a = await store.getJSON('auction:' + id);
  a.endsAt = Date.now() - 1000;
  await store.setJSON('auction:' + id, a);

  r = await call(rival, 'GET', `/api/auctions/${id}`);
  assert.strictEqual(r.json.status, 'closed');
  assert.strictEqual(r.json.isWinner, true);
  assert.strictEqual(r.json.payment.status, 'awaiting');
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 700 })).status, 400);

  // payment: only the winner gets a QR payload; seller and strangers do not
  r = await call(rival, 'GET', `/api/auctions/${id}/pay?remote=1`);
  assert.strictEqual(r.json.amount, 600 + 100 + 30);
  assert.ok(r.json.payload.includes('0066812345678'));
  assert.strictEqual(r.json.accountName, 'ร้านทดสอบ');
  assert.strictEqual((await call(buyer, 'GET', `/api/auctions/${id}/pay`)).status, 403);
  assert.strictEqual((await call(seller, 'GET', `/api/auctions/${id}/pay`)).json.payload, null);

  // seller cannot confirm before the winner reports, nor mark unpaid before the deadline
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 400);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'unpaid' })).status, 400);

  // winner reports payment with a slip
  assert.strictEqual((await call(rival, 'POST', `/api/auctions/${id}/pay`, { remote: true })).status, 400);
  r = await call(rival, 'POST', `/api/auctions/${id}/pay`, { remote: true, slip: IMG });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payment.amount, 730);
  assert.strictEqual((await fetch(`${base}/api/img?id=${id}&slip=1`, { headers: { Cookie: seller } })).status, 200);
  assert.strictEqual((await fetch(`${base}/api/img?id=${id}&slip=1`, { headers: { Cookie: buyer } })).status, 403);

  // seller confirms, then ships
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 403);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'shipped', tracking: 'TH123' })).status, 400);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 200);
  // shipping is blocked until the buyer gives an address; the seller cannot read it before confirming (here already confirmed) and strangers never can
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'shipped', tracking: 'TH123' })).status, 400);
  assert.strictEqual((await call(seller, 'GET', `/api/auctions/${id}/pay?addr=1`)).json.address, null);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/pay`, { action: 'address', name: 'ผู้ซื้อ ทดสอบ', phone: '0812345678', line: '99/9 ซอยทดสอบ แขวงทดสอบ เขตทดสอบ', province: 'กรุงเทพมหานคร', zip: '10110' })).status, 403);
  assert.strictEqual((await call(rival, 'POST', `/api/auctions/${id}/pay`, { action: 'address', name: 'ผู้ซื้อ ทดสอบ', phone: '0812345678', line: '99/9 ซอยทดสอบ แขวงทดสอบ เขตทดสอบ', province: 'กรุงเทพมหานคร', zip: '10110' })).status, 200);
  assert.strictEqual((await call(seller, 'GET', `/api/auctions/${id}/pay?addr=1`)).json.address.zip, '10110');
  r = await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'shipped', tracking: 'TH123' });
  assert.strictEqual(r.json.payment.tracking, 'TH123');
});

test('non-paying winner gets strikes and is blocked after two', async () => {
  const seller = await login('ศิลปิน');
  const flake = await login('คนไม่จ่าย');
  const ids = [];
  for (let i = 0; i < 2; i++) {
    await store.setRaw(`quota:dev:${encodeURIComponent('ศิลปิน').replace(/%/g, '').slice(0, 40)}:${new Date().toISOString().slice(0, 7)}`, '0');
    const r = await call(seller, 'POST', '/api/auctions', { title: 'งาน' + i, startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] });
    assert.strictEqual(r.status, 201);
    ids.push(r.json.id);
    assert.strictEqual((await call(flake, 'POST', `/api/auctions/${r.json.id}/bid`, { amount: 100 })).status, 200);
    const a = await store.getJSON('auction:' + r.json.id);
    a.endsAt = Date.now() - 1000;
    await store.setJSON('auction:' + r.json.id, a);
    await call(seller, 'GET', `/api/auctions/${r.json.id}`); // closes it
    const b = await store.getJSON('auction:' + r.json.id);
    b.payment.deadline = Date.now() - 1000;
    await store.setJSON('auction:' + r.json.id, b);
    assert.strictEqual((await call(seller, 'POST', `/api/auctions/${r.json.id}/confirm`, { action: 'unpaid' })).status, 200);
  }
  const me = await call(flake, 'GET', '/api/me');
  assert.strictEqual(me.json.user.blocked, true);
  const r = await call(seller, 'POST', '/api/auctions', { title: 'งานใหม่', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] });
  assert.strictEqual((await call(flake, 'POST', `/api/auctions/${r.json.id}/bid`, { amount: 100 })).status, 400);
});

test('free plan monthly quota is enforced', async () => {
  const s = await login('ศิลปินโควตา');
  await call(s, 'POST', '/api/me', { promptpay: '0899999999' });
  const mkA = () => call(s, 'POST', '/api/auctions', { title: 'งาน', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] });
  assert.strictEqual((await mkA()).status, 201);
  assert.strictEqual((await mkA()).status, 201);
  assert.strictEqual((await mkA()).status, 403);
});

test('auth endpoints: dev login is refused when LINE is configured, bad session rejected', async () => {
  assert.strictEqual((await call('sid=garbage.sig', 'GET', '/api/me')).json.user, null);
  process.env.LINE_CHANNEL_ID = 'x'; process.env.LINE_CHANNEL_SECRET = 'y';
  const r = await fetch(`${base}/api/auth/dev?name=hack`, { redirect: 'manual' });
  assert.strictEqual(r.status, 404);
  delete process.env.LINE_CHANNEL_ID; delete process.env.LINE_CHANNEL_SECRET;
});
