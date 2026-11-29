const test = require('node:test'), assert = require('node:assert');
process.env.FACEBOOK_APP_ID = 'app1'; process.env.FACEBOOK_APP_SECRET = 'sec'; process.env.SESSION_SECRET = 'x'.repeat(40);
const cb = require('../lib/routes/fb-callback');
const start = require('../lib/routes/facebook');

function fakeRes() {
  const h = {}; return { h, statusCode: 0, setHeader(k, v) { h[k.toLowerCase()] = v; }, getHeader(k) { return h[k.toLowerCase()]; }, writeHead(c, hh) { this.statusCode = c; Object.assign(h, hh); }, end() {} };
}

test('login redirect uses the app id and sets a state cookie', async () => {
  const res = fakeRes();
  await start({ headers: { host: 'x.test' }, url: '/api/auth/facebook' }, res);
  assert.match(String(res.h.location), /facebook\.com\/dialog\/oauth\?.*client_id=app1/);
  assert.match(String(res.h['set-cookie']), /fstate=/);
});

test('callback exchanges code, creates fb: user and sets session', async () => {
  global.fetch = async (u) => ({ json: async () => (String(u).includes('oauth/access_token') ? { access_token: 'T' } : { id: '123', name: 'Mali', picture: { data: { url: 'http://p' } } }) });
  const res = fakeRes();
  await cb({ headers: { host: 'x.test', cookie: 'fstate=abc' }, url: '/api/auth/fb-callback?code=c&state=abc' }, res);
  assert.match(String(res.h['set-cookie']), /sid=/);
  assert.equal(res.h.location, '/');
});

test('callback rejects a wrong state', async () => {
  const res = fakeRes();
  await cb({ headers: { host: 'x.test', cookie: 'fstate=abc' }, url: '/api/auth/fb-callback?code=c&state=zzz' }, res);
  assert.equal(res.statusCode, 400);
});
