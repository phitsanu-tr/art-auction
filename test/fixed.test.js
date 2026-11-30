const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '0'; process.env.FREE_AUCTIONS_PER_MONTH = '5';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());
const login = async (name) => (await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const mkFixed = (c, t, price = 500) => call(c, 'POST', '/api/auctions', { type: 'fixed', title: t, price, endsAt: Date.now() + 3_600_000, images: [IMG] });

test('fixed price: first buyer wins, others rejected, normal pay flow follows', async () => {
  const seller = await login('fixSeller'), b1 = await login('fixBuyerA'), b2 = await login('fixBuyerB');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านราคาเดียว', promptpay: '0812345678' });
  assert.strictEqual((await call(seller, 'POST', '/api/auctions', { type: 'fixed', title: 'ขายราคาเดียว', price: 505, endsAt: Date.now() + 3_600_000, images: [IMG] })).status, 400, 'price must end in 0');
  const c = await mkFixed(seller, 'ปลาราคาเดียว');
  assert.strictEqual(c.status, 201);
  const id = c.json.id;
  let v = (await call(b1, 'GET', '/api/auctions/' + id)).json;
  assert.strictEqual(v.type, 'fixed'); assert.strictEqual(v.current, 500); assert.strictEqual(v.status, 'open');

  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { amount: 600 })).status, 400, 'cannot bid on fixed');
  assert.strictEqual((await call(null, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 401);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 400, 'seller cannot buy own work');

  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { price: 450 })).json.current, 450, 'price editable before sale');
  const bought = await call(b1, 'POST', `/api/auctions/${id}/bid`, { buy: true });
  assert.strictEqual(bought.status, 200);
  assert.strictEqual(bought.json.auction.status, 'closed');
  assert.strictEqual(bought.json.auction.isWinner, true);
  assert.strictEqual((await call(b2, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 400, 'second buyer is too late');
  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { price: 100 })).status, 400, 'no price change after sale');

  const pay = await call(b1, 'POST', `/api/auctions/${id}/pay`, { slip: IMG });
  assert.strictEqual(pay.status, 200);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 200);
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/pay`, { action: 'address', name: 'ผู้ซื้อ ทดสอบ', phone: '0812345678', line: '99/9 ซอยทดสอบ แขวงทดสอบ เขตทดสอบ', province: 'กรุงเทพมหานคร', zip: '10110' })).status, 200);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'shipped', tracking: 'TH123' })).status, 200);
});

test('fixed price: simultaneous buyers, exactly one gets it', async () => {
  const seller = await login('raceSeller');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านแข่ง', promptpay: '0812345678' });
  const id = (await mkFixed(seller, 'ปลาแย่งกัน')).json.id;
  const buyers = await Promise.all(['raceA', 'raceB', 'raceC', 'raceD'].map(login));
  const rs = await Promise.all(buyers.map((b) => call(b, 'POST', `/api/auctions/${id}/bid`, { buy: true })));
  assert.strictEqual(rs.filter((r) => r.status === 200).length, 1);
});

test('fixed price: unpaid buyer is struck and the work goes back on sale', async () => {
  const seller = await login('relSeller'), buyer = await login('relBuyer');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านขายซ้ำ', promptpay: '0812345678' });
  const id = (await mkFixed(seller, 'ปลาขายซ้ำ')).json.id;
  await call(buyer, 'POST', `/api/auctions/${id}/bid`, { buy: true });
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'unpaid' })).status, 400, 'before the deadline');
  const a = await store.getJSON('auction:' + id); a.payment.deadline = Date.now() - 1000; await store.setJSON('auction:' + id, a);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'unpaid' })).status, 200);
  const v = (await call(seller, 'GET', '/api/auctions/' + id)).json;
  assert.strictEqual(v.status, 'open'); assert.strictEqual(v.bidCount, 0); assert.strictEqual(v.current, 500);
  assert.ok(v.endsAt > Date.now() + 6 * 864e5);
  const again = await login('relBuyer2');
  assert.strictEqual((await call(again, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 200, 'can be bought again');
});

test('auctions are unaffected: buy flag on an auction is refused', async () => {
  const seller = await login('plainSeller'), buyer = await login('plainBuyer');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านประมูล', promptpay: '0812345678' });
  const id = (await call(seller, 'POST', '/api/auctions', { title: 'ประมูลปกติ', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] })).json.id;
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 400);
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 200);
});

test('optional size / material / origin are saved, shown, editable and length-limited', async () => {
  const seller = await login('factSeller');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านข้อมูล', promptpay: '0812345678' });
  const mk2 = (extra) => call(seller, 'POST', '/api/auctions', { title: 'งานมีข้อมูล', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG], ...extra });
  assert.strictEqual((await mk2({ size: 'x'.repeat(61) })).status, 400);
  const id = (await mk2({ size: '4 × 3 ซม.', material: 'แก้วทะเล', origin: 'หาดหัวหิน' })).json.id;
  let v = (await call(seller, 'GET', '/api/auctions/' + id)).json;
  assert.deepStrictEqual([v.size, v.material, v.origin], ['4 × 3 ซม.', 'แก้วทะเล', 'หาดหัวหิน']);
  await call(seller, 'PUT', `/api/auctions/${id}`, { size: '', material: 'เงิน 925' });
  v = (await call(seller, 'GET', '/api/auctions/' + id)).json;
  assert.deepStrictEqual([v.size, v.material, v.origin], ['', 'เงิน 925', 'หาดหัวหิน']);
  const plain = (await mk2({})).json.id;
  assert.strictEqual((await call(seller, 'GET', '/api/auctions/' + plain)).json.size, '');
});
