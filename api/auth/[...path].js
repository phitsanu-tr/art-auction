// One serverless function for every /api/auth/* endpoint (Vercel Hobby allows at most 12 functions).
const routes = {
  line: require('../../lib/routes/line'),
  callback: require('../../lib/routes/callback'),
  facebook: require('../../lib/routes/facebook'),
  'fb-callback': require('../../lib/routes/fb-callback'),
  google: require('../../lib/routes/google'),
  'google-callback': require('../../lib/routes/google-callback'),
  'email-start': require('../../lib/routes/email-start'),
  'email-verify': require('../../lib/routes/email-verify'),
  dev: require('../../lib/routes/dev'),
  logout: require('../../lib/routes/logout'),
};

module.exports = async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.replace(/^\/api\/auth\//, '').replace(/\/+$/, '');
  const h = Object.prototype.hasOwnProperty.call(routes, name) ? routes[name] : null;
  if (!h) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: 'ไม่พบหน้านี้' }));
  }
  return h(req, res);
};
