const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '0'; process.env.FREE_AUCTIONS_PER_MONTH = '20'; process.env.SELLER_APPROVAL = '0'; process.env.ADMIN_IDS = 'dev:ordAdmin';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); delete process.env.ADMIN_IDS; delete process.env.SELLER_APPROVAL; });

const login = async (name) => (await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
let n = 0;
const img = () => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from(IMG.split(',')[1], 'base64'), Buffer.from('x' + n++)]).toString('base64');

// a paid-and-confirmed order between ordSeller and ordBuyer
async function order(seller, buyer, title) {
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านรีวิว', promptpay: '0812345678' });
  const c = await call(seller, 'POST', '/api/auctions', { title, startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] });
  assert.strictEqual(c.status, 201, JSON.stringify(c.json));
  const id = c.json.id;
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 200);
  const a = await store.getJSON('auction:' + id); a.endsAt = Date.now() - 1000; await store.setJSON('auction:' + id, a);
  assert.strictEqual((await call(buyer, 'GET', `/api/auctions/${id}`)).json.status, 'closed');
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/pay`, { slip: IMG })).status, 200);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 200);
  return id;
}

test('dispute: buyer reports, seller replies, admin resolves; one dispute per order', async () => {
  const admin = await login('ordAdmin'), seller = await login('ordSeller'), buyer = await login('ordBuyer'), other = await login('ordOther');
  const id = await order(seller, buyer, 'งานมีปัญหา');
  const pay = (c, b) => call(c, 'POST', `/api/auctions/${id}/pay`, b);
  assert.strictEqual((await pay(other, { action: 'dispute', reason: 'damaged', detail: 'แตกทั้งชิ้นเลยครับ' })).status, 403);
  assert.strictEqual((await pay(seller, { action: 'dispute', reason: 'damaged', detail: 'แตกทั้งชิ้นเลยครับ' })).status, 403);
  assert.strictEqual((await pay(buyer, { action: 'dispute', reason: 'damaged', detail: 'สั้น' })).status, 400);
  assert.strictEqual((await pay(buyer, { action: 'dispute', reason: 'damaged', detail: 'แตกทั้งชิ้นเลยครับ ส่งมาแล้วกล่องบุบ' })).status, 200);
  assert.strictEqual((await pay(buyer, { action: 'dispute', reason: 'other', detail: 'ส่งซ้ำอีกรอบทดสอบ' })).status, 400, 'only one per order');
  assert.strictEqual((await pay(buyer, { action: 'dispute-reply', reply: 'ผู้ซื้อแอบอ้าง' })).status, 403, 'buyer cannot reply as seller');
  assert.strictEqual((await pay(seller, { action: 'dispute-reply', reply: 'ส่งอย่างดีพร้อมหลักฐานวิดีโอ' })).status, 200);
  assert.strictEqual((await call(buyer, 'GET', `/api/auctions/${id}`)).json.dispute.reply, 'ส่งอย่างดีพร้อมหลักฐานวิดีโอ');

  assert.strictEqual((await call(seller, 'GET', '/api/hub?op=admin')).status, 403);
  const q = await call(admin, 'GET', '/api/hub?op=admin');
  assert.ok(q.json.disputes.some((d) => d.id === id));
  assert.strictEqual((await call(seller, 'POST', '/api/hub', { op: 'admin-dispute', id, resolution: 'x' })).status, 403);
  assert.strictEqual((await call(admin, 'POST', '/api/hub', { op: 'admin-dispute', id, resolution: 'ให้ตกลงคืนเงินครึ่งหนึ่ง' })).status, 200);
  const v = (await call(seller, 'GET', `/api/auctions/${id}`)).json;
  assert.strictEqual(v.dispute.status, 'resolved'); assert.match(v.dispute.resolution, /คืนเงิน/);
  assert.ok(!(await call(admin, 'GET', '/api/hub?op=admin')).json.disputes.some((d) => d.id === id));
  assert.ok((await call(admin, 'GET', '/api/hub?op=admin-audit')).json.log.some((l) => l.action === 'dispute:resolve'));
});

test('review: needs receipt, once only, feeds the seller rating', async () => {
  const seller = await login('ordSeller2'), buyer = await login('ordBuyer2');
  const id = await order(seller, buyer, 'งานรีวิว');
  const pay = (b) => call(buyer, 'POST', `/api/auctions/${id}/pay`, b);
  assert.strictEqual((await pay({ action: 'review', stars: 5 })).status, 400, 'not received yet');
  assert.strictEqual((await pay({ action: 'received' })).status, 200);
  assert.strictEqual((await pay({ action: 'review', stars: 9 })).status, 400);
  assert.strictEqual((await pay({ action: 'review', stars: 4, text: 'สวยมาก' })).status, 200);
  assert.strictEqual((await pay({ action: 'review', stars: 5 })).status, 400, 'once only');
  const key = (await call(seller, 'GET', '/api/me')).json.user.key;
  const page = await call(null, 'GET', '/api/hub?op=artist&k=' + key);
  assert.strictEqual(page.json.rating.count, 1); assert.strictEqual(page.json.rating.avg, 4);
  assert.strictEqual(page.json.rating.items[0].text, 'สวยมาก');
});

test('saved list and artist stats', async () => {
  const seller = await login('ordSeller3'), fan = await login('ordFan');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านสถิติ', promptpay: '0812345678' });
  const id = (await call(seller, 'POST', '/api/auctions', { title: 'งานที่ถูกใจ', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] })).json.id;
  assert.strictEqual((await call(fan, 'POST', '/api/hub', { op: 'like', id })).json.liked, true);
  await call(null, 'POST', '/api/hub', { op: 'view', id });
  assert.ok((await call(fan, 'GET', '/api/hub?op=saved')).json.auctions.some((a) => a.id === id));
  const st = (await call(seller, 'GET', '/api/hub?op=mystats')).json;
  assert.strictEqual(st.totals.likes, 1); assert.ok(st.totals.views >= 1); assert.strictEqual(st.totals.works, 1);
  await call(fan, 'POST', '/api/hub', { op: 'like', id });
  assert.strictEqual((await call(fan, 'GET', '/api/hub?op=saved')).json.auctions.length, 0, 'unliking removes it');
  assert.strictEqual((await call(null, 'GET', '/api/hub?op=saved')).status, 401);
});

test('export + delete account: blocked while an order is open, then removes personal data', async () => {
  const seller = await login('ordSeller4'), buyer = await login('ordBuyer4');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านลบ', promptpay: '0812345678' });
  const c = await call(seller, 'POST', '/api/auctions', { title: 'งานรอจ่าย', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] });
  const id = c.json.id;
  await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 });
  const ex = await call(buyer, 'POST', '/api/me', { action: 'export' });
  assert.strictEqual(ex.status, 200); assert.ok(Array.isArray(ex.json.bids) && ex.json.bids.length === 1); assert.ok(ex.json.account);
  let d = await call(buyer, 'POST', '/api/me', { action: 'delete-account', confirm: 'ลบบัญชี' });
  assert.strictEqual(d.status, 409, 'top bidder on an open auction'); assert.ok(d.json.reasons.length);
  const a = await store.getJSON('auction:' + id); a.endsAt = Date.now() - 1000; await store.setJSON('auction:' + id, a);
  await call(buyer, 'GET', `/api/auctions/${id}`);
  assert.strictEqual((await call(buyer, 'POST', '/api/me', { action: 'delete-account', confirm: 'ลบบัญชี' })).status, 409, 'unpaid order');
  assert.strictEqual((await call(buyer, 'POST', `/api/auctions/${id}/pay`, { slip: IMG })).status, 200);
  assert.strictEqual((await call(seller, 'POST', `/api/auctions/${id}/confirm`, { action: 'received' })).status, 200);
  assert.strictEqual((await call(buyer, 'POST', '/api/me', { action: 'delete-account', confirm: 'ผิด' })).status, 400, 'needs the typed confirmation');
  assert.strictEqual((await call(buyer, 'POST', '/api/me', { action: 'delete-account', confirm: 'ลบบัญชี' })).status, 200);
  assert.strictEqual((await call(buyer, 'GET', '/api/me')).json.user, null, 'old session no longer logs in');
  const rec = await call(seller, 'GET', `/api/auctions/${id}`);
  assert.strictEqual(rec.json.winnerName, 'ผู้ใช้ที่ลบบัญชี');
  const tomb = await store.getJSON('user:dev:ordbuyer4');
  assert.ok(!tomb || (tomb.deleted && !tomb.name && !tomb.email));
});

test('home list marks verified sellers; cron reminds; sitemap lists works', async () => {
  const seller = await login('ordSeller5'), buyer = await login('ordBuyer5');
  await call(seller, 'POST', '/api/me', { sellerName: 'ร้านเตือน', promptpay: '0812345678' });
  const id = (await call(seller, 'POST', '/api/auctions', { title: 'งานใกล้ปิด', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [img()] })).json.id;
  const list = await call(null, 'GET', '/api/auctions');
  assert.ok(list.json.auctions.find((x) => x.id === id) && 'sellerVerified' in list.json.auctions.find((x) => x.id === id));
  await call(buyer, 'POST', `/api/auctions/${id}/bid`, { amount: 100 });
  const cron = require('../lib/cron');
  const r1 = await cron.run();
  assert.ok(r1.closing >= 1);
  assert.strictEqual((await cron.run()).closing, 0, 'each work is reminded once');
  const notes = await call(buyer, 'GET', '/api/notifications');
  assert.ok(notes.json.items.some((i) => i.type === 'closing'));
  const xml = await (await fetch(base + '/sitemap.xml')).text();
  assert.match(xml, /<urlset/); assert.ok(xml.includes('/art/' + id));
  assert.strictEqual((await call(null, 'GET', '/api/hub?op=cron')).status, 200, 'dev (no secret, not production) may run it');
});

test('admin stats and user list are admin-only', async () => {
  const admin = await login('ordAdmin'), u = await login('ordPlain');
  assert.strictEqual((await call(u, 'GET', '/api/hub?op=admin-stats')).status, 403);
  assert.strictEqual((await call(u, 'GET', '/api/hub?op=admin-users')).status, 403);
  const s = await call(admin, 'GET', '/api/hub?op=admin-stats');
  assert.strictEqual(s.status, 200); assert.ok(s.json.users >= 1);
  assert.ok((await call(admin, 'GET', '/api/hub?op=admin-users&q=ordplain')).json.users.some((x) => x.name === 'ordPlain'));
});
