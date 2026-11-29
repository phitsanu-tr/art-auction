const crypto = require('crypto');
const { markLink } = require('../../lib/identity');
const { redirect, setCookie, wrap, fail } = require('../../lib/http');
const { lineConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!lineConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า LINE Login');
  await markLink(req, res);
  const state = crypto.randomBytes(16).toString('hex');
  setCookie(res, 'lstate', state, { maxAge: 600 });
  const base = process.env.BASE_URL || `https://${req.headers.host}`;
  const q = new URLSearchParams({
    response_type: 'code', client_id: process.env.LINE_CHANNEL_ID,
    redirect_uri: base + '/api/auth/callback', state, scope: 'profile openid',
  });
  redirect(res, 'https://access.line.me/oauth2/v2.1/authorize?' + q);
});
