// Local testing only: signs in as a made-up user. Refuses to run when LINE is configured or in production.
const { redirect, setCookie, wrap, fail } = require('../../lib/http');
const { makeSession, upsertUser, devMode } = require('../../lib/auth');

module.exports = wrap(async (req, res) => {
  if (!devMode()) throw fail(404, 'ไม่พบหน้านี้');
  const url = new URL(req.url, 'http://x');
  const name = (url.searchParams.get('name') || 'ผู้ทดสอบ').slice(0, 30);
  const slug = encodeURIComponent(name).replace(/%/g, '').slice(0, 40) || 'user';
  const user = await upsertUser({ id: 'dev:' + slug, name });
  setCookie(res, 'sid', makeSession(user.id), { maxAge: 30 * 86400 });
  const next = url.searchParams.get('next') || '/';
  redirect(res, /^\/(?!\/)/.test(next) ? next : '/');
});
