const crypto = require('crypto');
const { markLink } = require('../../lib/identity');
const { redirect, setCookie, wrap, fail } = require('../../lib/http');
const { facebookConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!facebookConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า Facebook Login');
  await markLink(req, res);
  const state = crypto.randomBytes(16).toString('hex');
  setCookie(res, 'fstate', state, { maxAge: 600 });
  const base = process.env.BASE_URL || `https://${req.headers.host}`;
  const q = new URLSearchParams({
    client_id: process.env.FACEBOOK_APP_ID, redirect_uri: base + '/api/auth/fb-callback',
    state, response_type: 'code', scope: 'public_profile',
  });
  redirect(res, 'https://www.facebook.com/dialog/oauth?' + q);
});
