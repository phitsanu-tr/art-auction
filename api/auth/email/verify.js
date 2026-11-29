const { send, readBody, setCookie, wrap, fail } = require('../../../lib/http');
const { emailConfigured, makeSession } = require('../../../lib/auth');
const { resolveLogin } = require('../../../lib/identity');
const { normalize, isEmail, check } = require('../../../lib/emailcode');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'ไม่รองรับวิธีนี้');
  if (!emailConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่าการส่งอีเมล');
  const b = await readBody(req);
  const email = normalize(b.email);
  if (!isEmail(email) || !(await check(email, b.code))) throw fail(400, 'รหัสไม่ถูกต้องหรือหมดอายุ');
  const user = await resolveLogin(req, res, { provider: 'email', pid: email, name: email.split('@')[0] });
  setCookie(res, 'sid', makeSession(user.id), { maxAge: 30 * 86400 });
  send(res, 200, { ok: true });
});
