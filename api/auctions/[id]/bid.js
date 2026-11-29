const store = require('../../../lib/store');
const rules = require('../../../lib/rules');
const { send, readBody, wrap, fail } = require('../../../lib/http');
const { requireUser } = require('../../../lib/auth');
const { loadAuction } = require('../../../lib/auctions');
const { toView } = require('../../../lib/view');
const { events } = require('../../../lib/notify');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'ใช้ POST');
  const user = await requireUser(req);
  const amount = Number((await readBody(req)).amount);
  const id = req.query.id;
  await loadAuction(id); // 404 if missing, closes it if its time is up

  const out = await store.withLock('auction:' + id, async () => {
    const now = Date.now();
    const a = await store.getJSON('auction:' + id);
    let closed = false;
    if (rules.finalize(a, now)) {
      await store.setJSON('auction:' + id, a);
      closed = true;
    }
    const err = rules.validateBid(a, user, amount, now);
    if (err) { if (closed) { await events.closed(a); await require('../../../lib/realtime').auctionChanged(id); } throw fail(400, err); }
    const prev = a.currentBidderId;
    const { extended } = rules.applyBid(a, user, amount, now);
    await store.setJSON('auction:' + id, a);
    return { a, extended, now, prev };
  });
  if (out.prev && out.prev !== user.id) await events.outbid(out.a, out.prev);
  await events.newBid(out.a);
  await require('../../../lib/realtime').auctionChanged(id);
  send(res, 200, { extended: out.extended, auction: toView(out.a, out.now, user) });
});
