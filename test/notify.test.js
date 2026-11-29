const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../dev-server');
const store = require('../lib/store');

let server, base, sent = [];
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '1';
  const real = global.fetch;
  global.fetch = async (u, o) => {
    if (String(u).startsWith('https://api.resend.com') || String(u).startsWith('https://api.line.me')) { sent.push({ u: String(u), body: JSON.parse(o.body) }); return { ok: true, json: async () => ({}) }; }
    return real(u, o);
  };
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM; delete process.env.LINE_MESSAGING_TOKEN; });

const login = async (name) => (await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

test('bell, email and LINE notifications along an auction', async () => {
  const seller = await login('notifySeller'), a = await login('bidderA'), b = await login('bidderB');
  process.env.RESEND_API_KEY = 'x'; process.env.EMAIL_FROM = 'a@b.c'; process.env.LINE_MESSAGING_TOKEN = 'tok'; // after the dev logins (dev login is off once email is configured)
  // give bidder A an email and LINE id, as a real login would
  const me = await call(a, 'GET', '/api/me');
  const u = await store.getJSON('user:' + me.json.user.id);
  u.email = 'a@example.com'; u.lineUserId = 'Uaaa'; await store.setJSON('user:' + u.id, u);

  await call(seller, 'POST', '/api/me', { sellerName: 'ร้าน', promptpay: '0812345678' });
  const r = await call(seller, 'POST', '/api/auctions', { title: 'งานแจ้งเตือน', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [IMG] });
  const id = r.json.id;
  await call(a, 'POST', `/api/auctions/${id}/bid`, { amount: 100 });
  sent = [];
  await call(b, 'POST', `/api/auctions/${id}/bid`, { amount: 200 }); // outbids A

  let n = await call(a, 'GET', '/api/notifications');
  assert.strictEqual(n.json.items[0].type, 'outbid');
  assert.strictEqual(n.json.unread, 1);
  assert.ok(sent.some((s) => s.u.includes('resend') && s.body.to[0] === 'a@example.com'), 'email sent');
  assert.ok(sent.some((s) => s.u.includes('line.me') && s.body.to === 'Uaaa'), 'LINE pushed');
  assert.strictEqual((await call(a, 'GET', '/api/me')).json.unread, 1);

  // seller got the first bid with channels, the second only in the bell
  const sn = (await call(seller, 'GET', '/api/notifications')).json.items.filter((i) => i.type === 'bid');
  assert.strictEqual(sn.length, 2);

  // turning LINE off stops the push
  await call(a, 'POST', '/api/notifications', { action: 'prefs', email: true, line: false });
  await call(a, 'POST', `/api/auctions/${id}/bid`, { amount: 300 });
  sent = [];
  await call(b, 'POST', `/api/auctions/${id}/bid`, { amount: 400 });
  assert.ok(!sent.some((s) => s.u.includes('line.me')));
  assert.ok(sent.some((s) => s.u.includes('resend')));

  await call(a, 'POST', '/api/notifications', { action: 'read' });
  assert.strictEqual((await call(a, 'GET', '/api/notifications')).json.unread, 0);
  assert.strictEqual((await call(null, 'GET', '/api/notifications')).status, 401);

  // closing notifies winner and seller once
  const au = await store.getJSON('auction:' + id); au.endsAt = Date.now() - 1000; await store.setJSON('auction:' + id, au);
  await call(seller, 'GET', `/api/auctions/${id}`); await call(seller, 'GET', `/api/auctions/${id}`);
  const won = (await call(b, 'GET', '/api/notifications')).json.items.filter((i) => i.type === 'won');
  assert.strictEqual(won.length, 1);
  assert.strictEqual((await call(seller, 'GET', '/api/notifications')).json.items.filter((i) => i.type === 'sold').length, 1);
});
