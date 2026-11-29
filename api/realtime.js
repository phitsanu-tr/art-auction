const { send, wrap } = require('../lib/http');
const rt = require('../lib/realtime');

// GET /api/realtime -> { enabled } ; with ?token=1 -> a signed Ably TokenRequest (subscribe-only)
module.exports = wrap(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.searchParams.get('token')) {
    const t = rt.tokenRequest();
    if (!t) return send(res, 404, { error: 'realtime ไม่ได้เปิดใช้' });
    res.setHeader('Cache-Control', 'no-store');
    return send(res, 200, t);
  }
  send(res, 200, { enabled: rt.enabled() });
});
