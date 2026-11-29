const test = require('node:test'), assert = require('node:assert');
process.env.SESSION_SECRET = 'x'.repeat(40);
const store = require('../lib/store');
const share = require('../api/share');
const { createAuction } = require('../lib/auctions');

const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const res = () => { const h = {}; return { h, body: '', setHeader(k, v) { h[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; };

test('share page carries Open Graph tags for a real auction and escapes text', async () => {
  store._resetMemory();
  const seller = { id: 'u1', name: 'S', plan: 'free', promptpay: '0812345678', sellerName: 'ศิลปิน<b>' };
  const a = await createAuction(seller, { title: 'ปลาวาฬ "น้อย"', desc: 'x', startPrice: 400, endsAt: Date.now() + 3_600_000, images: [IMG] });
  const r = res();
  await share({ headers: { host: 'x.test' }, url: '/api/share?id=' + a.id }, r);
  assert.match(r.body, /og:title/);
  assert.ok(r.body.includes('ศิลปิน&lt;b&gt;'));
  assert.match(r.body, /og:image/);
  assert.match(r.body, /ปลาวาฬ &quot;น้อย&quot;/);
});

test('unknown id still returns a generic preview, never an error page', async () => {
  const r = res();
  await share({ headers: { host: 'x.test' }, url: '/api/share?id=deadbeef' }, r);
  assert.match(r.body, /SiamCraft/);
});

test('no id: redirected home', async () => {
  const r = res(); r.statusCode = 0;
  await share({ headers: { host: 'x.test' }, url: '/api/share' }, r);
  assert.strictEqual(r.statusCode, 302);
});
