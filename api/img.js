const store = require('../lib/store');
const { wrap, fail } = require('../lib/http');
const { loadAuction } = require('../lib/auctions');
const { currentUser } = require('../lib/auth');

function sendDataUrl(res, dataUrl, cache) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw fail(404, 'ไม่พบรูป');
  res.statusCode = 200;
  res.setHeader('Content-Type', m[1]);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', cache);
  res.end(Buffer.from(m[2], 'base64'));
}

// /api/img?id=<auction>&n=<index>  -> artwork photo (public)
// /api/img?id=<auction>&slip=1     -> payment slip (seller and winner only)
module.exports = wrap(async (req, res) => {
  const q = req.query || {};
  const a = await loadAuction(q.id);
  if (q.slip) {
    const u = await currentUser(req);
    if (!u || (u.id !== a.sellerId && u.id !== a.winnerId)) throw fail(403, 'ไม่มีสิทธิ์ดูสลิป');
    return sendDataUrl(res, await store.getRaw('slip:' + a.id), 'private, no-store');
  }
  const n = Number(q.n);
  if (!Number.isInteger(n) || n < 0 || n >= a.imageCount) throw fail(404, 'ไม่พบรูป');
  sendDataUrl(res, await store.getRaw(`img:${a.id}:${n}`), 'public, max-age=86400');
});
