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
  // Same user, more than 8 bid clicks in 10 s is a script or a stuck key, not a person raising a bid.
  if (await store.hit('rl:bid:' + user.id, 10e3) > 8) throw fail(429, 'กดบิทถี่เกินไป รอสักครู่แล้วลองใหม่');
  const body = await readBody(req);
  const amount = Number(body.amount);
  const id = req.query.id;
  await loadAuction(id); // 404 if missing, closes it if its time is up

  if (body.buy === true) { // fixed-price: the first buyer wins, decided under the lock
    const sold = await store.withLock('auction:' + id, async () => {
      const now = Date.now();
      const a = await store.getJSON('auction:' + id);
      let closed = false;
      if (rules.finalize(a, now)) { await store.setJSON('auction:' + id, a); closed = true; }
      const err = rules.validateBuy(a, user, now);
      if (err) { if (closed) await events.closed(a); throw fail(400, err); }
      const prev = a.currentBidderId;
      rules.applyBuy(a, user, now);
      await store.setJSON('auction:' + id, a);
      return { a, now, prev };
    });
    await events.bought(sold.a);
    if (sold.prev && sold.prev !== user.id) await events.outbid(sold.a, sold.prev);
    await require('../../../lib/realtime').auctionChanged(id);
    return send(res, 200, { bought: true, auction: toView(sold.a, sold.now, user) });
  }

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
    const perr = rules.validateProxyMax(a, amount, body.max);
    if (perr) throw fail(400, perr);
    const prev = a.currentBidderId;
    const { extended } = rules.applyBid(a, user, amount, now);
    if (body.max !== undefined && body.max !== null && body.max !== '') rules.setProxy(a, user, body.max);
    rules.runProxies(a, now); // other proxy bidders answer, one step at a time, up to their maximum
    await store.setJSON('auction:' + id, a);
    return { a, extended, now, prev };
  });
  if (out.prev && out.prev !== user.id) await events.outbid(out.a, out.prev);
  await events.newBid(out.a);
  await require('../../../lib/realtime').auctionChanged(id);
  send(res, 200, { extended: out.extended, auction: toView(out.a, out.now, user) });
});
