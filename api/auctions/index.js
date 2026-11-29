const { send, readBody, wrap } = require('../../lib/http');
const { currentUser, requireUser } = require('../../lib/auth');
const { listAuctions, createAuction } = require('../../lib/auctions');
const { toView } = require('../../lib/view');

module.exports = wrap(async (req, res) => {
  const now = Date.now();
  if (req.method === 'POST') {
    const user = await requireUser(req);
    const a = await createAuction(user, await readBody(req), now);
    return send(res, 201, { id: a.id });
  }
  const viewer = await currentUser(req);
  const list = await listAuctions(now);
  send(res, 200, { now, auctions: list.map((a) => toView(a, now, viewer)) });
});
