const { send, readBody, setCookie, wrap, fail } = require('../../../lib/http');
const { emailConfigured, currentUser } = require('../../../lib/auth');
const store = require('../../../lib/store');
const { normalize, isEmail, issue } = require('../../../lib/emailcode');
const { sendMail } = require('../../../lib/mailer');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'ไม่รองรับวิธีนี้');
  if (!emailConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่าการส่งอีเมล');
  const b = await readBody(req);
  const email = normalize(b.email);
  if (!isEmail(email)) throw fail(400, 'อีเมลไม่ถูกต้อง');

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if ((await store.hit('rl:mail:e:' + email, 10 * 60 * 1000)) > 3 || (await store.hit('rl:mail:ip:' + ip, 60 * 60 * 1000)) > 20) {
    throw fail(429, 'ขอรหัสบ่อยเกินไป ลองใหม่ภายหลัง');
  }
  // Connect-another-login mode: only honoured while signed in.
  if (b.link && (await currentUser(req))) setCookie(res, 'plink', '1', { maxAge: 900 });
  else setCookie(res, 'plink', '', { maxAge: 0 });

  const code = await issue(email);
  await sendMail(email, 'รหัสเข้าสู่ระบบของคุณ', `รหัสเข้าสู่ระบบ: ${code}\nรหัสนี้ใช้ได้ 10 นาที ถ้าคุณไม่ได้ขอรหัสนี้ ให้ละเว้นอีเมลนี้ได้เลย`);
  send(res, 200, { ok: true });
});
