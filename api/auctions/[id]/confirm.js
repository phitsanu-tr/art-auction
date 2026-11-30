const store = require('../../../lib/store');
const { loadAuction } = require('../../../lib/auctions');
const { send, readBody, wrap, fail } = require('../../../lib/http');
const { requireUser } = require('../../../lib/auth');
const { events } = require('../../../lib/notify');

const MAX_STRIKES = 2;

// Seller actions after the auction closes: received | unpaid | shipped
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'ใช้ POST');
  const user = await requireUser(req);
  const id = req.query.id;
  const a = await loadAuction(id);
  if (a.status !== 'closed') throw fail(400, 'ประมูลนี้ยังไม่ปิดหรือไม่มีผู้ชนะ');
  if (user.id !== a.sellerId) throw fail(403, 'เฉพาะผู้ขายเท่านั้น');
  const b = await readBody(req);
  const action = String(b.action);

  const payment = await store.withLock('auction:' + id, async () => {
    const cur = await store.getJSON('auction:' + id);
    const p = cur.payment;
    const now = Date.now();
    if (action === 'received') {
      if (p.status !== 'reported') throw fail(400, 'ผู้ชนะยังไม่ได้แจ้งโอน');
      p.status = 'confirmed'; p.confirmedAt = now;
    } else if (action === 'unpaid') {
      if (p.status === 'confirmed') throw fail(400, 'ยืนยันรับเงินไปแล้ว');
      if (p.status === 'unpaid') throw fail(400, 'บันทึกไปแล้ว');
      if (now < p.deadline) throw fail(400, 'ยังไม่ครบกำหนดชำระ 24 ชั่วโมง');
      p.status = 'unpaid';
      const w = await store.getJSON('user:' + cur.winnerId);
      if (w) {
        w.strikes = (w.strikes || 0) + 1;
        if (w.strikes >= MAX_STRIKES) w.blocked = true;
        await store.setJSON('user:' + w.id, w);
      }
      if (cur.type === 'fixed') require('../../../lib/rules').relist(cur, now); // back on sale
    } else if (action === 'shipped') {
      if (p.status !== 'confirmed') throw fail(400, 'ต้องยืนยันรับเงินก่อน');
      if (p.addrRequired && !p.addressAt) throw fail(400, 'ผู้ซื้อยังไม่ได้กรอกที่อยู่จัดส่ง');
      const t = String(b.tracking || '').trim().slice(0, 40);
      if (!t) throw fail(400, 'กรุณาใส่เลขพัสดุ');
      p.tracking = t; p.shippedAt = now;
      if (p.confirmedAt) await store.withLock('shipstat:' + cur.sellerId, async () => { const r = (await store.getJSON('shipstat:' + cur.sellerId)) || { n: 0, ms: 0 }; r.n += 1; r.ms += Math.max(0, now - Math.max(p.confirmedAt, p.addressAt || 0)); await store.setJSON('shipstat:' + cur.sellerId, r); });
    } else {
      throw fail(400, 'คำสั่งไม่ถูกต้อง');
    }
    await store.setJSON('auction:' + id, cur);
    return p;
  });
  if (action === 'received') { await store.incr('sold:' + a.sellerId); await store.setJSON('lastsale:' + a.sellerId, { amount: (payment && payment.amount) || a.current, at: Date.now() }); await events.confirmed(a); }
  await require('../../../lib/realtime').auctionChanged(req.query.id);
  if (action === 'shipped') await events.shipped({ ...a, payment });
  send(res, 200, { payment });
});
