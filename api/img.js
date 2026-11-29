const { wrap, fail } = require('../lib/http');
const { loadAuction } = require('../lib/auctions');
const { currentUser } = require('../lib/auth');
const files = require('../lib/files');
const store = require('../lib/store');

function sendImage(res, img, cache) {
  if (!img) throw fail(404, 'ไม่พบรูป');
  res.statusCode = 200;
  res.setHeader('Content-Type', img.type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', cache);
  res.end(img.buf);
}

// /api/img?id=<auction>&n=<index>  -> artwork photo (public; only used when photos are kept in Redis)
// /api/img?id=<auction>&slip=1     -> payment slip (seller and winner only)
module.exports = wrap(async (req, res) => {
  const q = req.query || {};
  const a = await loadAuction(q.id);
  if (q.payqr) { // the seller's own bank QR picture: seller, or winner of a closed auction
    const u = await currentUser(req);
    if (!u || (u.id !== a.sellerId && !(a.status === 'closed' && u.id === a.winnerId))) throw fail(403, 'ไม่มีสิทธิ์ดู QR');
    const seller = u.id === a.sellerId ? u : await store.getJSON('user:' + a.sellerId);
    if (u.id !== a.sellerId && require('../lib/payout').holdUntil(seller)) throw fail(403, 'ผู้ขายเพิ่งเปลี่ยนข้อมูลรับเงิน ระบบพักการแสดงชั่วคราว')
    return sendImage(res, await files.readQr(seller), 'private, no-store');
  }
  if (q.slip) {
    const u = await currentUser(req);
    if (!u || (u.id !== a.sellerId && u.id !== a.winnerId)) throw fail(403, 'ไม่มีสิทธิ์ดูสลิป');
    return sendImage(res, await files.readSlip(a), 'private, no-store');
  }
  const n = Number(q.n);
  if (!Number.isInteger(n) || n < 0 || n >= a.imageCount) throw fail(404, 'ไม่พบรูป');
  const stored = a.images && a.images[n];
  if (stored && /^https:\/\//.test(stored)) { // photo lives in Blob: send the browser straight there
    res.statusCode = 302; res.setHeader('Location', stored); return res.end();
  }
  sendImage(res, await files.readArtworkFromRedis(a.id, n), 'public, max-age=86400');
});
