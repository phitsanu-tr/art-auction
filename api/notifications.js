const store = require('../lib/store');
const notify = require('../lib/notify');
const { send, readBody, wrap, fail } = require('../lib/http');
const { requireUser } = require('../lib/auth');

// GET -> the bell list.  POST { action: 'read' } marks all read;  POST { action: 'prefs', email, line } sets channels.
module.exports = wrap(async (req, res) => {
  const user = await requireUser(req);
  if (req.method === 'POST') {
    const b = await readBody(req);
    if (b.action === 'read') { await notify.markAllRead(user.id); return send(res, 200, { ok: true }); }
    if (b.action === 'prefs') {
      user.notify = { email: b.email !== false, line: b.line !== false };
      await store.setJSON('user:' + user.id, user);
      return send(res, 200, { notify: user.notify });
    }
    throw fail(400, 'คำสั่งไม่ถูกต้อง');
  }
  send(res, 200, await notify.list(user.id));
});
