const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '0'; process.env.FREE_AUCTIONS_PER_MONTH = '2';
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
const mk = (c, t) => call(c, 'POST', '/api/auctions', { title: t, startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG, IMG] });

test('seller edits freely before bids, only appends after, can delete only without bids', async () => {
  const seller = await login('editSeller'), buyer = await login('editBuyer'), other = await login('editOther');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน', promptpay: '0812345678' });
  let r = await mk(seller, 'ชื่อเดิม'); assert.strictEqual(r.status, 201);
  const id = r.json.id;

  assert.strictEqual((await call(other, 'PUT', `/api/auctions/${id}`, { title: 'hack' })).status, 403);
  assert.strictEqual((await call(null, 'PUT', `/api/auctions/${id}`, { title: 'hack' })).status, 401);
  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { title: 'x' })).status, 400, 'title too short');

  r = await call(seller, 'PUT', `/api/auctions/${id}`, { title: 'ชื่อใหม่', desc: 'รายละเอียดใหม่', category: 'jelly', keep: [1], add: [IMG, IMG] });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.title, 'ชื่อใหม่');
  assert.strictEqual(r.json.category, 'jelly');
  assert.strictEqual(r.json.images.length, 3);
  assert.strictEqual((await fetch(`${base}${r.json.images[2]}`)).status, 200, 'rebuilt photo is served');
  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { keep: [], add: [] })).status, 400, 'needs at least one photo');
  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { keep: [7] })).status, 400);

  // after a bid: no changes except an appended note
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 200);
  assert.strictEqual((await call(seller, 'PUT', `/api/auctions/${id}`, { title: 'เปลี่ยนหลังบิด' })).status, 400);
  r = await call(seller, 'PUT', `/api/auctions/${id}`, { appendDesc: 'ขนาด 5 ซม.' });
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.desc.startsWith('รายละเอียดใหม่') && r.json.desc.includes('ขนาด 5 ซม.'));
  assert.strictEqual(r.json.title, 'ชื่อใหม่');
  assert.strictEqual((await call(seller, 'DELETE', `/api/auctions/${id}`)).status, 400, 'cannot delete after a bid');
});

test('deleting an auction without bids gives the monthly slot back', async () => {
  const seller = await login('delSeller');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน', promptpay: '0812345678' });
  assert.strictEqual((await mk(seller, 'งานหนึ่ง')).status, 201);
  const r2 = await mk(seller, 'งานสอง'); assert.strictEqual(r2.status, 201);
  assert.strictEqual((await mk(seller, 'งานสาม')).status, 403, 'free plan: 2 per month');
  assert.strictEqual((await call(seller, 'DELETE', `/api/auctions/${r2.json.id}`)).status, 200);
  assert.strictEqual((await call(seller, 'GET', `/api/auctions/${r2.json.id}`)).status, 404);
  const list = await call(seller, 'GET', '/api/auctions');
  assert.ok(!list.json.auctions.some((a) => a.id === r2.json.id));
  assert.strictEqual((await mk(seller, 'งานสาม')).status, 201, 'slot returned');
});
