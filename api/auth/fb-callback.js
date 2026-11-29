const { redirect, setCookie, parseCookies, wrap, fail } = require('../../lib/http');
const { resolveLogin } = require('../../lib/identity');
const { makeSession, facebookConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!facebookConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า Facebook Login');
  const url = new URL(req.url, 'http://x');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== parseCookies(req).fstate) throw fail(400, 'การเข้าสู่ระบบไม่สมบูรณ์ ลองใหม่อีกครั้ง');
  const base = process.env.BASE_URL || `https://${req.headers.host}`;

  const tq = new URLSearchParams({
    client_id: process.env.FACEBOOK_APP_ID, client_secret: process.env.FACEBOOK_APP_SECRET,
    redirect_uri: base + '/api/auth/fb-callback', code,
  });
  const tok = await fetch('https://graph.facebook.com/oauth/access_token?' + tq).then((r) => r.json());
  if (!tok.access_token) throw fail(400, 'Facebook ไม่ยืนยันการเข้าสู่ระบบ');

  const pq = new URLSearchParams({ fields: 'id,name,picture.type(large)', access_token: tok.access_token });
  const p = await fetch('https://graph.facebook.com/me?' + pq).then((r) => r.json());
  if (!p.id) throw fail(400, 'อ่านโปรไฟล์ Facebook ไม่สำเร็จ');

  const user = await resolveLogin(req, res, { provider: 'facebook', pid: p.id, name: p.name, pic: p.picture && p.picture.data && p.picture.data.url });
  setCookie(res, 'sid', makeSession(user.id), { maxAge: 30 * 86400 });
  setCookie(res, 'fstate', '', { maxAge: 0 });
  redirect(res, '/');
});
