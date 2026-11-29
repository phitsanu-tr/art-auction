const { redirect, setCookie, parseCookies, wrap, fail } = require('../../lib/http');
const { resolveLogin } = require('../../lib/identity');
const { makeSession, lineConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!lineConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า LINE Login');
  const url = new URL(req.url, 'http://x');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== parseCookies(req).lstate) throw fail(400, 'การเข้าสู่ระบบไม่สมบูรณ์ ลองใหม่อีกครั้ง');
  const base = process.env.BASE_URL || `https://${req.headers.host}`;

  const tok = await fetch('https://api.line.me/oauth2/v2.1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: base + '/api/auth/callback',
      client_id: process.env.LINE_CHANNEL_ID, client_secret: process.env.LINE_CHANNEL_SECRET,
    }),
  }).then((r) => r.json());
  if (!tok.access_token) throw fail(400, 'LINE ไม่ยืนยันการเข้าสู่ระบบ');

  const p = await fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: 'Bearer ' + tok.access_token },
  }).then((r) => r.json());
  if (!p.userId) throw fail(400, 'อ่านโปรไฟล์ LINE ไม่สำเร็จ');

  const user = await resolveLogin(req, res, { provider: 'line', pid: p.userId, name: p.displayName, pic: p.pictureUrl });
  setCookie(res, 'sid', makeSession(user.id), { maxAge: 30 * 86400 });
  setCookie(res, 'lstate', '', { maxAge: 0 });
  redirect(res, '/');
});
