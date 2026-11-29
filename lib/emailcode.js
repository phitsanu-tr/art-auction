const crypto = require('crypto');
const store = require('./store');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const normalize = (e) => String(e || '').trim().toLowerCase();
const isEmail = (e) => e.length <= 254 && EMAIL_RE.test(e);
const secret = () => process.env.SESSION_SECRET || 'dev-only-secret';
const hash = (email, code) => crypto.createHmac('sha256', secret()).update(email + ':' + code).digest('hex');

async function issue(email) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await store.setRawPx('otp:' + email, JSON.stringify({ h: hash(email, code), tries: 0 }), CODE_TTL_MS);
  return code;
}

// Returns true once, and burns the code. Wrong guesses are counted and the code dies after MAX_TRIES.
async function check(email, code) {
  const raw = await store.getRaw('otp:' + email);
  if (!raw) return false;
  const o = JSON.parse(raw);
  if (o.tries >= MAX_TRIES) { await store.del('otp:' + email); return false; }
  const good = Buffer.from(hash(email, String(code || '').trim()));
  const real = Buffer.from(o.h);
  if (good.length === real.length && crypto.timingSafeEqual(good, real)) { await store.del('otp:' + email); return true; }
  o.tries += 1;
  await store.setRawPx('otp:' + email, JSON.stringify(o), CODE_TTL_MS);
  return false;
}

module.exports = { normalize, isEmail, issue, check, MAX_TRIES };
