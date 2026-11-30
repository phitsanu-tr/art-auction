const store = require('../../../lib/store');
const { buildPayload } = require('../../../lib/promptpay');
const { IMG_RE, loadAuction, listAuctions } = require('../../../lib/auctions');
const { send, readBody, wrap, fail } = require('../../../lib/http');
const { requireUser } = require('../../../lib/auth');
const files = require('../../../lib/files');
const { events } = require('../../../lib/notify');
const slipLib = require('../../../lib/slip');
const payoutLib = require('../../../lib/payout');

const baseFor = (a, remote) => a.current + a.shipping + (remote ? a.remoteExtra : 0);
// exact amount to transfer: whole baht plus this order's own satang (when the feature is on)
const amountFor = (a, remote) => (baseFor(a, remote) * 100 + ((a.payment && a.payment.satang) || 0)) / 100;

// Give a pending order its own satang (1-99) that no other pending order of the same seller uses.
async function ensureSatang(id) {
  if (!slipLib.satangOn()) return 0;
  return store.withLock('auction:' + id, async () => {
    const cur = await store.getJSON('auction:' + id);
    if (!cur.payment || cur.payment.satang) return (cur.payment && cur.payment.satang) || 0;
    const used = new Set();
    for (const o of await listAuctions(Date.now())) {
      if (o.id !== id && o.sellerId === cur.sellerId && o.status === 'closed' && o.payment && ['awaiting', 'reported'].includes(o.payment.status) && o.payment.satang) used.add(o.payment.satang);
    }
    let n = (parseInt(String(id).slice(0, 4), 16) % 99) + 1;
    for (let i = 0; i < 99 && used.has(n); i++) n = (n % 99) + 1;
    cur.payment.satang = n;
    await store.setJSON('auction:' + id, cur);
    return n;
  });
}

module.exports = wrap(async (req, res) => {
  const user = await requireUser(req);
  const id = req.query.id;
  const a = await loadAuction(id);
  if (a.status !== 'closed') throw fail(400, 'ประมูลนี้ยังไม่ปิดหรือไม่มีผู้ชนะ');
  const isSeller = user.id === a.sellerId, isWinner = user.id === a.winnerId;
  if (!isSeller && !isWinner) throw fail(403, 'เฉพาะผู้ขายและผู้ชนะเท่านั้น');
  const seller = await store.getJSON('user:' + a.sellerId);

  if (req.method === 'POST') {
    const b = await readBody(req);
    if (b.action && b.action !== 'slip') {
      const out = await require('../../../lib/orders').act(user, id, b);
      await require('../../../lib/realtime').auctionChanged(id);
      return send(res, 200, out);
    }
    if (!isWinner) throw fail(403, 'เฉพาะผู้ชนะเท่านั้น');
    if (typeof b.slip !== 'string' || b.slip.length > 700000 || !IMG_RE.test(b.slip)) throw fail(400, 'กรุณาแนบสลิป (รูปภาพ)');
    const out = await store.withLock('auction:' + id, async () => {
      const cur = await store.getJSON('auction:' + id);
      if (cur.payment.status === 'confirmed') throw fail(400, 'ศิลปินยืนยันรับเงินแล้ว');
      if (cur.payment.status === 'unpaid') throw fail(400, 'รายการนี้ถูกบันทึกว่าไม่ได้ชำระ');
      const chk = await slipLib.analyze(b.slip, id);
      cur.payment = { ...cur.payment, status: 'reported', remote: !!b.remote, amount: amountFor(cur, !!b.remote), addrRequired: true, reportedAt: Date.now(), check: { status: chk.status, at: Date.now() } };
      const url = await files.saveSlip(id, b.slip);
      if (url) cur.slipUrl = url; else delete cur.slipUrl;
      await store.setJSON('auction:' + id, cur);
      return cur;
    });
    await events.reported(out);
    await require('../../../lib/realtime').auctionChanged(req.query.id);
    return send(res, 200, { payment: out.payment });
  }

  if (new URL(req.url, 'http://x').searchParams.get('addr') === '1') { res.setHeader('Cache-Control', 'private, no-store'); return send(res, 200, await require('../../../lib/address').read(user, id)); }
  const remote = new URL(req.url, 'http://x').searchParams.get('remote') === '1';
  const holdUntil = isWinner ? payoutLib.holdUntil(seller) : 0;
  if (holdUntil) {
    const need = holdUntil + 12 * 3600e3; // the buyer keeps at least 12h to pay once the pause ends
    if (a.payment.status === 'awaiting' && a.payment.deadline < need) {
      await store.withLock('auction:' + id, async () => { const c = await store.getJSON('auction:' + id); if (c.payment && c.payment.status === 'awaiting' && c.payment.deadline < need) { c.payment.deadline = need; await store.setJSON('auction:' + id, c); } });
      a.payment.deadline = need;
    }
  }
  if (holdUntil) return send(res, 200, { amount: amountFor(a, remote), remote, status: a.payment.status, deadline: a.payment.deadline, accountName: seller.sellerName || seller.name, method: 'hold', holdUntil, payload: null, qrUrl: null });
  if (isWinner && a.payment.status === 'awaiting') a.payment.satang = await ensureSatang(id);
  const amount = amountFor(a, remote);
  const qrMode = seller.payMethod === 'qr' && seller.hasQr;
  send(res, 200, {
    amount, remote, status: a.payment.status, deadline: a.payment.deadline,
    accountName: seller.sellerName || seller.name,
    method: qrMode ? 'qr' : 'promptpay',
    payload: isWinner && !qrMode ? buildPayload(seller.promptpay, amount) : null,
    qrUrl: isWinner && qrMode ? `/api/img?id=${id}&payqr=1` : null,
  });
});
