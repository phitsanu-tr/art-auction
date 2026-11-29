const store = require('../../../lib/store');
const { buildPayload } = require('../../../lib/promptpay');
const { IMG_RE, loadAuction } = require('../../../lib/auctions');
const { send, readBody, wrap, fail } = require('../../../lib/http');
const { requireUser } = require('../../../lib/auth');
const files = require('../../../lib/files');
const { events } = require('../../../lib/notify');

const amountFor = (a, remote) => a.current + a.shipping + (remote ? a.remoteExtra : 0);

module.exports = wrap(async (req, res) => {
  const user = await requireUser(req);
  const id = req.query.id;
  const a = await loadAuction(id);
  if (a.status !== 'closed') throw fail(400, 'ประมูลนี้ยังไม่ปิดหรือไม่มีผู้ชนะ');
  const isSeller = user.id === a.sellerId, isWinner = user.id === a.winnerId;
  if (!isSeller && !isWinner) throw fail(403, 'เฉพาะผู้ขายและผู้ชนะเท่านั้น');
  const seller = await store.getJSON('user:' + a.sellerId);

  if (req.method === 'POST') {
    if (!isWinner) throw fail(403, 'เฉพาะผู้ชนะเท่านั้น');
    const b = await readBody(req);
    if (typeof b.slip !== 'string' || b.slip.length > 700000 || !IMG_RE.test(b.slip)) throw fail(400, 'กรุณาแนบสลิป (รูปภาพ)');
    const out = await store.withLock('auction:' + id, async () => {
      const cur = await store.getJSON('auction:' + id);
      if (cur.payment.status === 'confirmed') throw fail(400, 'ศิลปินยืนยันรับเงินแล้ว');
      if (cur.payment.status === 'unpaid') throw fail(400, 'รายการนี้ถูกบันทึกว่าไม่ได้ชำระ');
      cur.payment = { ...cur.payment, status: 'reported', remote: !!b.remote, amount: amountFor(cur, !!b.remote), reportedAt: Date.now() };
      const url = await files.saveSlip(id, b.slip);
      if (url) cur.slipUrl = url; else delete cur.slipUrl;
      await store.setJSON('auction:' + id, cur);
      return cur;
    });
    await events.reported(out);
    await require('../../../lib/realtime').auctionChanged(req.query.id);
    return send(res, 200, { payment: out.payment });
  }

  const remote = new URL(req.url, 'http://x').searchParams.get('remote') === '1';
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
