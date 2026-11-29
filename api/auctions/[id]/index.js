const { send, readBody, wrap } = require('../../../lib/http');
const { currentUser, requireUser } = require('../../../lib/auth');
const { loadAuction, updateAuction, deleteAuction } = require('../../../lib/auctions');
const { toView } = require('../../../lib/view');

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
  const a = await loadAuction(req.query.id, now);
  send(res, 200, toView(a, now, await currentUser(req)));
});
