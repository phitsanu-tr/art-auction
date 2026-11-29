const crypto = require('crypto');
const store = require('./store');
const { parseCookies, fail } = require('./http');

const isProd = () => process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
const lineConfigured = () => !!(process.env.LINE_CHANNEL_ID && process.env.LINE_CHANNEL_SECRET);
// Dev login is available only when no login provider is configured and we are not in production.
const facebookConfigured = () => !!(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);
const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const emailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
const devMode = () => !lineConfigured() && !facebookConfigured() && !googleConfigured() && !emailConfigured() && !isProd();

function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (isProd()) throw new Error('SESSION_SECRET is not set');
  return 'dev-only-secret';
}

const hmac = (s) => crypto.createHmac('sha256', secret()).update(s).digest('base64url');

function makeSession(userId) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + 30 * 864e5 })).toString('base64url');
  return payload + '.' + hmac(payload);
}

function readSession(token) {
  if (!token) return null;
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const good = hmac(payload);
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return d.exp > Date.now() ? d : null;
  } catch { return null; }
}

async function currentUser(req) {
  const s = readSession(parseCookies(req).sid);
  const u = s ? await store.getJSON('user:' + s.uid) : null;
  return u && !u.deleted ? u : null;
}

async function requireUser(req) {
  const u = await currentUser(req);
  if (!u) throw fail(401, 'กรุณาเข้าสู่ระบบก่อน');
  return u;
}

async function upsertUser({ id, name, pic }) {
  let u = await store.getJSON('user:' + id);
  if (!u) u = { id, strikes: 0, blocked: false, plan: 'free', createdAt: Date.now() };
  if (u.deleted) { delete u.deleted; delete u.deletedAt; u.createdAt = Date.now(); }
  u.name = String(name || 'ผู้ใช้').slice(0, 40);
  u.pic = pic || u.pic || '';
  await store.setJSON('user:' + id, u);
  await store.sadd('users', id);
  return u;
}

const publicUser = (u) => u && ({
  id: u.id, name: u.name, pic: u.pic, sellerName: u.sellerName || '', promptpay: u.promptpay || '',
  payMethod: u.payMethod === 'qr' ? 'qr' : 'promptpay', hasQr: !!u.hasQr, payReady: u.payMethod === 'qr' ? !!u.hasQr : !!u.promptpay,
  payoutHoldUntil: require('./payout').holdUntil(u), plan: u.plan, blocked: !!u.blocked, logins: u.logins || [],
  key: require('./sellers').sellerKey(u.id), profile: { bio: (u.profile && u.profile.bio) || '', place: (u.profile && u.profile.place) || '', handle: (u.profile && u.profile.handle) || '', links: (u.profile && u.profile.links) || {} },
  seller: require('./sellers').sellerInfo(u), joinedAt: u.createdAt || 0,
});

module.exports = { devMode, lineConfigured, facebookConfigured, googleConfigured, emailConfigured, makeSession, readSession, currentUser, requireUser, upsertUser, publicUser, isProd };
