// One function for the social, profile and admin endpoints (Vercel Hobby allows 12 functions in total).
// GET  /api/hub?op=artist&k=<key> | comments&id=<id> | admin | proof&uid=<uid>&n=<n>
// POST /api/hub  { op: follow | like | view | comment | comment-delete | report | profile | apply | decide | admin-auction | admin-ban, ... }
const store = require('../lib/store');
const { send, readBody, wrap, fail } = require('../lib/http');
const { currentUser, requireUser, publicUser } = require('../lib/auth');
const { loadAuction } = require('../lib/auctions');
const sellers = require('../lib/sellers');
const social = require('../lib/social');
const files = require('../lib/files');

module.exports = wrap(async (req, res) => {
  const now = Date.now();
  if (req.method === 'GET') {
    const q = req.query || {};
    const viewer = await currentUser(req);
    if (q.op === 'artist') return send(res, 200, await social.artistPage(q.k, viewer, now));
    if (q.op === 'comments') {
      const a = await loadAuction(q.id, now);
      if (a.hidden && !(viewer && (viewer.id === a.sellerId || sellers.isAdmin(viewer)))) throw fail(404, 'ไม่พบประมูลนี้');
      return send(res, 200, { comments: await social.listComments(q.id, viewer, a) });
    }
    if (q.op === 'admin') return send(res, 200, await social.adminQueue(await requireUser(req)));
    if (q.op === 'proof') {
      const admin = await requireUser(req);
      if (!sellers.isAdmin(admin)) throw fail(403, 'เฉพาะแอดมิน');
      const u = await store.getJSON('user:' + String(q.uid || ''));
      const n = Number(q.n);
      const img = u && Number.isInteger(n) && n >= 0 && n < 3 ? await files.readProof(u, n) : null;
      if (!img) throw fail(404, 'ไม่พบรูป');
      res.statusCode = 200; res.setHeader('Content-Type', img.type); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store');
      return res.end(img.buf);
    }
    throw fail(404, 'ไม่พบคำสั่ง');
  }
  if (req.method !== 'POST') throw fail(405, 'ใช้ GET หรือ POST');
  const b = await readBody(req);
  if (b.op === 'view') return send(res, 200, await social.viewBump(b.id)); // anyone may count as a viewer
  const user = await requireUser(req);
  switch (b.op) {
    case 'follow': return send(res, 200, await social.followToggle(user, b.k));
    case 'like': return send(res, 200, await social.likeToggle(user, b.id));
    case 'comment': return send(res, 200, { comments: await social.addComment(user, b.id, b.text) });
    case 'comment-delete': return send(res, 200, { comments: await social.deleteComment(user, b.id, b.cid) });
    case 'report': return send(res, 200, await social.report(user, b.id, b.reason, b.detail));
    case 'profile': { await sellers.saveProfile(user, b); await social.ensureKey(user.id); return send(res, 200, { user: publicUser(user) }); }
    case 'apply': {
      if (user.blocked) throw fail(403, 'บัญชีของคุณถูกจำกัดสิทธิ์');
      if (await store.hit('apply:' + user.id, 864e5) > 5) throw fail(429, 'ส่งใบสมัครบ่อยเกินไป ลองใหม่พรุ่งนี้');
      await sellers.apply(user, b); await social.ensureKey(user.id);
      return send(res, 200, { user: publicUser(user) });
    }
    case 'decide': { const u = await sellers.decide(user, b.uid, b.decision, b.note); return send(res, 200, { status: u.seller.status }); }
    case 'admin-auction': return send(res, 200, await social.adminAuction(user, b.id, b.action));
    case 'admin-ban': return send(res, 200, await social.adminBan(user, b.uid));
    default: throw fail(400, 'คำสั่งไม่ถูกต้อง');
  }
});
