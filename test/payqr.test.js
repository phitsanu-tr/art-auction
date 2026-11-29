// Seller who receives money through an uploaded bank QR picture instead of PromptPay.
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '1';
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

test('QR payment method: needs a picture, works without a phone, picture is private', async () => {
  const seller = await login('ศิลปินคิวอาร์'), buyer = await login('ผู้ซื้อคิวอาร์'), other = await login('คนนอก');
  const auc = { title: 'งาน QR', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] };

  assert.strictEqual((await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน QR', payMethod: 'qr' })).status, 400, 'qr method needs a picture');
  assert.strictEqual((await call(seller, 'POST', '/api/me', { payMethod: 'qr', payQr: 'data:text/html;base64,AAAA' })).status, 400, 'only images');
  let r = await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน QR', payMethod: 'qr', payQr: IMG });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.user.payMethod, 'qr');
  assert.strictEqual(r.json.user.payReady, true);
  assert.ok(!JSON.stringify(r.json).includes('payQrUrl'));

  r = await call(seller, 'POST', '/api/auctions', auc);
  assert.strictEqual(r.status, 201, 'no phone needed');
  const id = r.json.id;
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 200);
  const a = await store.getJSON('auction:' + id); a.endsAt = Date.now() - 1000; await store.setJSON('auction:' + id, a);
  await call(seller, 'GET', `/api/auctions/${id}`); // closes it

  r = await call(buyer, 'GET', `/api/auctions/${id}/pay`);
  assert.strictEqual(r.json.method, 'qr');
  assert.strictEqual(r.json.payload, null);
  assert.ok(r.json.qrUrl.includes('payqr=1'));

  const get = (cookie) => fetch(`${base}/api/img?id=${id}&payqr=1`, { headers: cookie ? { Cookie: cookie } : {} });
  assert.strictEqual((await get(buyer)).status, 200);
  assert.strictEqual((await get(seller)).status, 200);
  assert.strictEqual((await get(other)).status, 403);
  assert.strictEqual((await get(null)).status, 403);

  // switching back to PromptPay shows a generated QR again
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน QR', payMethod: 'promptpay', promptpay: '0812345678' });
  r = await call(buyer, 'GET', `/api/auctions/${id}/pay`);
  assert.strictEqual(r.json.method, 'promptpay');
  assert.ok(r.json.payload);
});
