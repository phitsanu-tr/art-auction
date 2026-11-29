const crypto = require('crypto');
const { markLink } = require('../../lib/identity');
const { redirect, setCookie, wrap, fail } = require('../../lib/http');
const { googleConfigured } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!googleConfigured()) throw fail(503, 'ยังไม่ได้ตั้งค่า Google Login');
  await markLink(req, res);
  const state = crypto.randomBytes(16).toString('hex');
  setCookie(res, 'gstate', state, { maxAge: 600 });
  const base = process.env.BASE_URL || `https://${req.headers.host}`;
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: base + '/api/auth/google-callback',
    response_type: 'code', scope: 'openid profile', state, prompt: 'select_account',
  });
  redirect(res, 'https://accounts.google.com/o/oauth2/v2/auth?' + q);
});
