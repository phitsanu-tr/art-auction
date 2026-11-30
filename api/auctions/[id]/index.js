const { send, readBody, wrap } = require('../../../lib/http');
const { currentUser, requireUser } = require('../../../lib/auth');
const { loadAuction, updateAuction, deleteAuction } = require('../../../lib/auctions');
const { toView } = require('../../../lib/view');
const { isAdmin } = require('../../../lib/sellers');
const { fail } = require('../../../lib/http');
const social = require('../../../lib/social');

module.exports = wrap(async (req, res) => {
  const now = Date.now();
  if (req.method === 'PUT') { // seller edits their own auction
    const user = await requireUser(req);
    const a = await updateAuction(user, req.query.id, await readBody(req), now);
    return send(res, 200, toView(a, now, user));
  }
  if (req.method === 'DELETE') {
    const user = await requireUser(req);
    return send(res, 200, await deleteAuction(user, req.query.id, now));
  }
  await require('../../../lib/reminders').maybeRun(now);
  const a = await loadAuction(req.query.id, now);
  const viewer = await currentUser(req);
  if (a.hidden && !(viewer && (viewer.id === a.sellerId || isAdmin(viewer)))) throw fail(404, 'ไม่พบประมูลนี้');
  const v = toView(a, now, viewer);
  if (req.query.full === '1') { // the page asks for the heavy extras once; polling skips them
    v.social = await social.counts(a.id, viewer);
    v.seller = a.demo ? null : await social.sellerCard(a.sellerId);
    v.rating = a.demo ? { avg: 0, count: 0 } : await require('../../../lib/orders').rating(a.sellerId);
    v.remindMe = !!viewer && await require('../../../lib/reminders').has(viewer.id, a.id);
    v.followingSeller = !!(viewer && v.seller && ((await require('../../../lib/store').smembers('followers:' + a.sellerId)) || []).includes(viewer.id));
  }
  send(res, 200, v);
});
