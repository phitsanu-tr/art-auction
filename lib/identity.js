// One person = one account, however many login providers they connect.
// ident:<provider>:<id> -> user id. A provider is only attached to an existing account
// when the person is already signed in AND explicitly chose "connect another login".
const store = require('./store');
const { parseCookies, setCookie, fail } = require('./http');
const { currentUser, upsertUser } = require('./auth');

const PROVIDERS = ['line', 'facebook', 'google', 'email'];

// Called by each provider's start endpoint: /api/auth/<p>?link=1 while signed in.
async function markLink(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.searchParams.get('link') === '1' && (await currentUser(req))) setCookie(res, 'plink', '1', { maxAge: 600 });
  else setCookie(res, 'plink', '', { maxAge: 0 });
}

async function resolveLogin(req, res, { provider, pid, name, pic }) {
  if (!PROVIDERS.includes(provider)) throw fail(400, 'ช่องทางเข้าสู่ระบบไม่ถูกต้อง');
  const identKey = `ident:${provider}:${pid}`;
  const legacyId = `${provider}:${pid}`;
  let uid = await store.getRaw(identKey);
  if (!uid && (await store.getJSON('user:' + legacyId))) uid = legacyId; // accounts made before ident existed

  const linking = parseCookies(req).plink === '1';
  setCookie(res, 'plink', '', { maxAge: 0 });
  const me = linking ? await currentUser(req) : null;

  let user;
  if (me) {
    if (uid && uid !== me.id) throw fail(409, 'ช่องทางนี้ผูกกับบัญชีอื่นอยู่แล้ว');
    user = me;
  } else {
    user = await upsertUser({ id: uid || legacyId, name, pic });
  }
  await store.setRaw(identKey, user.id);
  let touched = false;
  if ((user.pids || {})[provider] !== pid) { user.pids = { ...(user.pids || {}), [provider]: pid }; touched = true; }
  if (provider === 'email' && user.email !== pid) { user.email = pid; touched = true; }
  if (provider === 'line' && user.lineUserId !== pid) { user.lineUserId = pid; touched = true; }
  if (touched) await store.setJSON('user:' + user.id, user);
  const logins = new Set(user.logins || []);
  logins.add(provider);
  if (me || !user.logins || user.logins.length !== logins.size) {
    user.logins = [...logins];
    await store.setJSON('user:' + user.id, user);
  }
  return user;
}

module.exports = { PROVIDERS, markLink, resolveLogin };
