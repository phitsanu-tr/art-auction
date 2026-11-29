const { redirect, setCookie, parseCookies, wrap, fail } = require('../../lib/http');
const { resolveLogin } = require('../../lib/identity');
const { makeSession, googleConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!googleConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า Google Login');
  const url = new URL(req.url, 'http://x');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== parseCookies(req).gstate) throw fail(400, 'การเข้าสู่ระบบไม่สมบูรณ์ ลองใหม่อีกครั้ง');
  const base = process.env.BASE_URL || `https://${req.headers.host}`;

  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: base + '/api/auth/google-callback',
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  }).then((r) => r.json());
  if (!tok.access_token) throw fail(400, 'Google ไม่ยืนยันการเข้าสู่ระบบ');

  const p = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + tok.access_token },
  }).then((r) => r.json());
  if (!p.sub) throw fail(400, 'อ่านโปรไฟล์ Google ไม่สำเร็จ');

  const user = await resolveLogin(req, res, { provider: 'google', pid: p.sub, name: p.name, pic: p.picture });
  setCookie(res, 'sid', makeSession(user.id), { maxAge: 30 * 86400 });
  setCookie(res, 'gstate', '', { maxAge: 0 });
  redirect(res, '/');
});
