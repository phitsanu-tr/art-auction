const { send, readBody, wrap } = require('../../lib/http');
const { currentUser, requireUser } = require('../../lib/auth');
const { isAdmin, isVerified } = require('../../lib/sellers');
const store = require('../../lib/store');
const { listAuctions, createAuction } = require('../../lib/auctions');
const { toView } = require('../../lib/view');

module.exports = wrap(async (req, res) => {
  const now = Date.now();
  if (req.method === 'POST') {
    const user = await requireUser(req);
    const a = await createAuction(user, await readBody(req), now);
    return send(res, 201, { id: a.id });
  }
  await require('../../lib/reminders').maybeRun(now);
  const viewer = await currentUser(req);
  const list = await listAuctions(now);
  const seeAll = isAdmin(viewer);
  const shown = list.filter((a) => !a.hidden || seeAll || (viewer && viewer.id === a.sellerId)); // reported/removed works stay hidden from everyone else
  const sids = [...new Set(shown.map((a) => a.sellerId))];
  const us = await store.mgetJSON(sids.map((i) => 'user:' + i));
  const ok = new Set(sids.filter((id, i) => us[i] && isVerified(us[i])));
  // seller rating in the same round trip, so a card can show "★ 4.8 · 12" without one request per card
  const rs = await store.mgetJSON(sids.map((i) => 'reviews:' + i));
  const rating = new Map(sids.map((id, i) => { const r = rs[i]; return [id, r && r.n ? { avg: Math.round((r.sum / r.n) * 10) / 10, count: r.n } : { avg: 0, count: 0 }]; }));
  send(res, 200, { now, auctions: shown.map((a) => ({ ...toView(a, now, viewer), sellerVerified: ok.has(a.sellerId), sellerRating: rating.get(a.sellerId) })) });
});
