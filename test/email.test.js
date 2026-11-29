const test = require('node:test'), assert = require('node:assert');
process.env.SESSION_SECRET = 'x'.repeat(40); process.env.RESEND_API_KEY = 'k'; process.env.EMAIL_FROM = 'A <a@b.test>';
const store = require('../lib/store');
const start = require('../lib/routes/email-start');
const verify = require('../lib/routes/email-verify');

const res = () => { const h = {}; return { h, body: '', statusCode: 0, setHeader(k, v) { h[k.toLowerCase()] = v; }, getHeader(k) { return h[k.toLowerCase()]; }, end(b) { this.body = b; } }; };
const post = (body) => ({ method: 'POST', headers: { cookie: '', 'x-forwarded-for': '1.1.1.1' }, url: '/', body });
let mails;
const stubMail = () => { mails = []; global.fetch = async (u, o) => { mails.push(JSON.parse(o.body)); return { ok: true }; }; };
const codeOf = () => mails[mails.length - 1].text.match(/\d{6}/)[0];

test('code from email logs in; wrong code and replay fail', async () => {
  store._resetMemory(); stubMail();
  await start(post({ email: 'Mali@Example.com' }), res());
  assert.equal(mails[0].to[0], 'mali@example.com');
  const code = codeOf();
  let r = res(); await verify(post({ email: 'mali@example.com', code: '000000' === code ? '111111' : '000000' }), r);
  assert.equal(r.statusCode, 400);
  r = res(); await verify(post({ email: 'mali@example.com', code }), r);
  assert.equal(r.statusCode, 200);
  assert.match(String(r.h['set-cookie']), /sid=/);
  r = res(); await verify(post({ email: 'mali@example.com', code }), r);
  assert.equal(r.statusCode, 400);
});

test('code dies after 5 wrong tries', async () => {
  store._resetMemory(); stubMail();
  await start(post({ email: 'a@b.co' }), res());
  const code = codeOf(); const bad = code === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) await verify(post({ email: 'a@b.co', code: bad }), res());
  const r = res(); await verify(post({ email: 'a@b.co', code }), r);
  assert.equal(r.statusCode, 400);
});

test('limits code requests per email and rejects bad addresses', async () => {
  store._resetMemory(); stubMail();
  let r = res(); await start(post({ email: 'not-an-email' }), r); assert.equal(r.statusCode, 400);
  for (let i = 0; i < 3; i++) { r = res(); await start(post({ email: 'x@y.co' }), r); assert.equal(r.statusCode, 200); }
  r = res(); await start(post({ email: 'x@y.co' }), r); assert.equal(r.statusCode, 429);
});
