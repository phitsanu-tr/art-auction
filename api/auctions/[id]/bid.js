const store = require('../../../lib/store');
const rules = require('../../../lib/rules');
const { send, readBody, wrap, fail } = require('../../../lib/http');
const { requireUser } = require('../../../lib/auth');
const { loadAuction } = require('../../../lib/auctions');
const { toView } = require('../../../lib/view');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'ใช้ POST');
  const user = await requireUser(req);
  const amount = Number((await readBody(req)).amount);
  const id = req.query.id;
  await loadAuction(id); // 404 if missing, closes it if its time is up

  const out = await store.withLock('auction:' + id, async () => {
    const now = Date.now();
    const a = await store.getJSON('auction:' + id);
    if (rules.finalize(a, now)) {
      await store.setJSON('auction:' + id, a);
    }
    const err = rules.validateBid(a, user, amount, now);
    if (err) throw fail(400, err);
    const { extended } = rules.applyBid(a, user, amount, now);
    await store.setJSON('auction:' + id, a);
    return { a, extended, now };
  });
  send(res, 200, { extended: out.extended, auction: toView(out.a, out.now, user) });
});
