const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const { maskName } = require('../lib/view');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '0'; process.env.FREE_AUCTIONS_PER_MONTH = '20'; process.env.SELLER_APPROVAL = '0';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); delete process.env.SELLER_APPROVAL; });
const login = async (name) => (await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const img = () => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from(IMG.split(',')[1], 'base64'), Buffer.from('pg' + Math.random())]).toString('base64');

test('maskName keeps the first letters only', () => {
  assert.strictEqual(maskName('ต้นกล้า'), 'ต้น***');
  assert.strictEqual(maskName('Bob'), 'Bo***');
  assert.strictEqual(maskName('A'), 'A***');
  assert.strictEqual(maskName(''), '');
});

test('new facts, masked bidders, bidder count, edit log', async () => {
  const seller = await login('pgSeller'), b1 = await login('pgBidderOne'), b2 = await login('pgBidderTwo');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านหน้าประมูล', promptpay: '0812345678' });
  const bad = await call(seller, 'POST', '/api/auctions', { title: 'งานผิด', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()], kind: 'nope' });
  assert.strictEqual(bad.status, 400);
  const c = await call(seller, 'POST', '/api/auctions', { title: 'งานทดสอบหน้า', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()],
    kind: 'original', condition: 'new', technique: 'เจียรมือ', year: '2569', shipDays: '3' });
  assert.strictEqual(c.status, 201, JSON.stringify(c.json));
  const id = c.json.id;
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 200);
  assert.strictEqual((await call(b2, 'POST', `/api/auctions/${id}/bid`, { amount: 150 })).status, 200);
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { amount: 200 })).status, 200);

  const pub = (await call(null, 'GET', `/api/auctions/${id}`)).json;
  assert.strictEqual(pub.kind, 'original'); assert.strictEqual(pub.technique, 'เจียรมือ'); assert.strictEqual(pub.year, '2569'); assert.strictEqual(pub.shipDays, '3');
  assert.strictEqual(pub.bidCount, 3); assert.strictEqual(pub.bidders, 2);
  assert.ok(pub.bids.every((b) => b.name.endsWith('***')), JSON.stringify(pub.bids));
  assert.ok(pub.topBidder.endsWith('***'));
  const mine = (await call(b1, 'GET', `/api/auctions/${id}`)).json;
  assert.ok(mine.youBid && mine.youAreTop && mine.bids.filter((b) => b.mine).length === 2);
  const sv = (await call(seller, 'GET', `/api/auctions/${id}`)).json;
  assert.ok(sv.bids.some((b) => b.name === 'pgBidderOne'), 'seller sees real names');

  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { appendDesc: 'ตัวจี้ยาว 4.5 ซม.' })).status, 200);
  const after = (await call(null, 'GET', `/api/auctions/${id}`)).json;
  assert.strictEqual(after.editLog.length, 1); assert.match(after.editLog[0].text, /4\.5/);
});

test('seller ship stats are recorded when an order ships', async () => {
  const seller = await login('pgSeller2'), buyer = await login('pgBuyer2');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านส่งของ', promptpay: '0812345678' });
  const c = await call(seller, 'POST', '/api/auctions', { title: 'งานส่งของ', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] });
  const id = c.json.id;
  await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 });
  const a = await store.getJSON('auction:' + id); a.endsAt = Date.now() - 1000; await store.setJSON('auction:' + id, a);
  await call(buyer, 'GET', `/api/auctions/${id}`);
  await call(buyer, 'POST', `/api/auctions/${id}/pay`, { slip: IMG });
  await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' });
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/pay`, { action: 'address', name: 'ผู้ซื้อ ทดสอบ', phone: '0812345678', line: '99/9 ซอยทดสอบ แขวงทดสอบ เขตทดสอบ', province: 'กรุงเทพมหานคร', zip: '10110' })).status, 200);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'shipped', tracking: 'TH123' })).status, 200);
  const st = await store.getJSON('shipstat:' + a.sellerId);
  assert.strictEqual(st.n, 1);
  const card = (await call(null, 'GET', `/api/auctions/${id}?full=1`)).json.seller;
  assert.ok(card.ship && card.ship.n === 1);
});

test('new works get a 12-character link; old 8-character links still load', async () => {
  const { newWorkId } = require('../lib/auctions');
  assert.match(newWorkId(), /^[0-9a-z]{12}$/);
  assert.ok(newWorkId(Date.now() + 5000).slice(0, 6) >= newWorkId().slice(0, 6), 'time prefix grows');
  const seller = await login('pgSeller3');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านลิงก์', promptpay: '0812345678' });
  const c = await call(seller, 'POST', '/api/auctions', { title: 'งานลิงก์ใหม่', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] });
  assert.strictEqual(c.status, 201);
  assert.match(c.json.id, /^[0-9a-z]{12}$/);
  assert.strictEqual((await call(null, 'GET', `/api/auctions/${c.json.id}`)).status, 200);
  const old = { ...(await store.getJSON('auction:' + c.json.id)), id: 'abcdef12' };
  await store.setJSON('auction:abcdef12', old);
  assert.strictEqual((await call(null, 'GET', '/api/auctions/abcdef12')).status, 200);
  const page = await fetch(`${base}/art/${c.json.id}`);
  assert.strictEqual(page.status, 200);
});
