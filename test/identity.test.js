const test = require('node:test'), assert = require('node:assert');
process.env.SESSION_SECRET = 'x'.repeat(40);
const store = require('../lib/store');
const { makeSession } = require('../lib/auth');
const { resolveLogin } = require('../lib/identity');

const res = () => { const h = {}; return { h, setHeader(k, v) { h[k.toLowerCase()] = v; }, getHeader(k) { return h[k.toLowerCase()]; } }; };
const req = (cookie) => ({ headers: { cookie: cookie || '' }, url: '/' });
const sid = (uid) => 'sid=' + makeSession(uid);

test('first login creates an account and an ident entry; repeat login reuses it', async () => {
  store._resetMemory();
  const a = await resolveLogin(req(), res(), { provider: 'line', pid: 'U1', name: 'Mali' });
  const b = await resolveLogin(req(), res(), { provider: 'line', pid: 'U1', name: 'Mali' });
  assert.equal(a.id, b.id);
  assert.equal(await store.getRaw('ident:line:U1'), a.id);
  assert.deepEqual(b.logins, ['line']);
});

test('linking while signed in attaches the second provider to the same account', async () => {
  store._resetMemory();
  const a = await resolveLogin(req(), res(), { provider: 'line', pid: 'U1', name: 'Mali' });
  const g = await resolveLogin(req(sid(a.id) + '; plink=1'), res(), { provider: 'google', pid: 'G1', name: 'Mali G' });
  assert.equal(g.id, a.id);
  assert.deepEqual([...g.logins].sort(), ['google', 'line']);
  // signing in later with Google alone lands on the same account
  const again = await resolveLogin(req(), res(), { provider: 'google', pid: 'G1', name: 'Mali G' });
  assert.equal(again.id, a.id);
});

test('a signed-in user who just logs in with another provider is NOT merged automatically', async () => {
  store._resetMemory();
  const a = await resolveLogin(req(), res(), { provider: 'line', pid: 'U1', name: 'Mali' });
  const g = await resolveLogin(req(sid(a.id)), res(), { provider: 'google', pid: 'G1', name: 'Other' });
  assert.notEqual(g.id, a.id);
});

test('linking a provider that already belongs to another account is refused', async () => {
  store._resetMemory();
  const a = await resolveLogin(req(), res(), { provider: 'line', pid: 'U1', name: 'A' });
  const b = await resolveLogin(req(), res(), { provider: 'google', pid: 'G1', name: 'B' });
  await assert.rejects(() => resolveLogin(req(sid(a.id) + '; plink=1'), res(), { provider: 'google', pid: 'G1', name: 'B' }), (e) => e.status === 409 || e.statusCode === 409);
  assert.equal(await store.getRaw('ident:google:G1'), b.id);
});

test('accounts created before ident existed are found by their old id', async () => {
  store._resetMemory();
  await store.setJSON('user:line:U9', { id: 'line:U9', name: 'Old', strikes: 1, plan: 'free' });
  const u = await resolveLogin(req(), res(), { provider: 'line', pid: 'U9', name: 'Old' });
  assert.equal(u.id, 'line:U9');
  assert.equal(u.strikes, 1);
});

test('every /api/auth route Vercel serves is a single path segment (nested segments 404 on Vercel)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'api', 'auth', '[...path].js'), 'utf8');
  const keys = [...src.matchAll(/^\s*'?([a-z-]+(?:\/[a-z-]+)?)'?:\s*require/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 8);
  assert.deepEqual(keys.filter((k) => k.includes('/')), []);
});
