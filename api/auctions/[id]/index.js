const { send, wrap } = require('../../../lib/http');
const { currentUser } = require('../../../lib/auth');
const { loadAuction } = require('../../../lib/auctions');
const { toView } = require('../../../lib/view');

module.exports = wrap(async (req, res) => {
  const now = Date.now();
  const a = await loadAuction(req.query.id, now);
  send(res, 200, toView(a, now, await currentUser(req)));
});
