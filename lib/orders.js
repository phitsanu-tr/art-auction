// Buyer-side actions after payment is confirmed: received, dispute (seller replies, admin resolves), review.
const store = require('./store');
const { fail } = require('./http');
const sellers = require('./sellers');

const DISPUTE_REASONS = ['notreceived', 'notasdescribed', 'damaged', 'other'];
const txt = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const note = (...a) => require('./notify').notify(...a);

async function mutate(id, fn) {
  return store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (!a || a.status !== 'closed' || !a.payment) throw fail(400, 'รายการนี้ยังไม่มีคำสั่งซื้อ');
    const out = await fn(a);
    await store.setJSON('auction:' + id, a);
    return out;
  });
}

async function act(user, id, b) {
  const action = String(b.action);
  if (action === 'received' || action === 'dispute' || action === 'review') {
    const a = await store.getJSON('auction:' + id);
    if (!a || user.id !== a.winnerId) throw fail(403, 'เฉพาะผู้ซื้อเท่านั้น');
  }
  if (action === 'address') return require('./address').save(user, id, b);
  if (action === 'nudge') return require('./address').nudge(user, id);
  let title = '', sellerId = '', winnerId = '';
  const keep = (a) => { title = a.title; sellerId = a.sellerId; winnerId = a.winnerId; };

  if (action === 'received') {
    await mutate(id, (a) => {
      keep(a);
      if (a.payment.status !== 'confirmed') throw fail(400, 'ผู้ขายยังไม่ยืนยันรับเงิน');
      if (a.payment.receivedAt) throw fail(400, 'บันทึกไปแล้ว');
      a.payment.receivedAt = Date.now();
    });
    await note(sellerId, { type: 'received', title: 'ผู้ซื้อแจ้งว่าได้รับงานแล้ว', body: title, path: '/art/' + id });
    return { ok: true };
  }
  if (action === 'dispute') {
    const reason = DISPUTE_REASONS.includes(b.reason) ? b.reason : 'other';
    const detail = txt(b.detail, 400);
    if (detail.length < 10) throw fail(400, 'กรุณาอธิบายปัญหาอย่างน้อย 10 ตัวอักษร');
    await mutate(id, (a) => {
      keep(a);
      if (a.payment.status !== 'confirmed') throw fail(400, 'แจ้งปัญหาได้หลังผู้ขายยืนยันรับเงินแล้ว');
      if (a.dispute) throw fail(400, 'รายการนี้แจ้งปัญหาไปแล้ว');
      if (a.payment.shippedAt && Date.now() > a.payment.shippedAt + 7 * 864e5) throw fail(400, 'แจ้งปัญหาได้ภายใน 7 วันหลังศิลปินส่งของ');
      a.dispute = { reason, detail, at: Date.now(), status: 'open' };
    });
    await store.sadd('disputes', id);
    await note(sellerId, { type: 'dispute', title: 'ผู้ซื้อแจ้งปัญหากับคำสั่งซื้อ', body: `${title} · กรุณาชี้แจงในหน้างาน แอดมินจะช่วยตรวจสอบ`, path: '/art/' + id });
    return { ok: true };
  }
  if (action === 'dispute-reply') {
    const reply = txt(b.reply, 400);
    if (reply.length < 5) throw fail(400, 'กรุณาพิมพ์คำชี้แจง');
    await mutate(id, (a) => {
      keep(a);
      if (user.id !== a.sellerId) throw fail(403, 'เฉพาะผู้ขายเท่านั้น');
      if (!a.dispute || a.dispute.status !== 'open') throw fail(400, 'ไม่มีข้อพิพาทที่เปิดอยู่');
      a.dispute.reply = reply; a.dispute.replyAt = Date.now();
    });
    await note(winnerId, { type: 'dispute', title: 'ผู้ขายชี้แจงเรื่องที่คุณแจ้ง', body: title, path: '/art/' + id });
    return { ok: true };
  }
  if (action === 'review') {
    const stars = Math.round(Number(b.stars));
    if (!(stars >= 1 && stars <= 5)) throw fail(400, 'ให้คะแนน 1-5 ดาว');
    const text = txt(b.text, 200);
    await mutate(id, (a) => {
      keep(a);
      if (a.payment.status !== 'confirmed' || !(a.payment.receivedAt || a.payment.tracking)) throw fail(400, 'รีวิวได้หลังได้รับงานแล้ว');
      if (a.review) throw fail(400, 'รีวิวไปแล้ว');
      a.review = { stars, text, at: Date.now(), name: String(a.winnerName || '').slice(0, 30) };
    });
    await store.withLock('reviews:' + sellerId, async () => {
      const r = (await store.getJSON('reviews:' + sellerId)) || { sum: 0, n: 0, items: [] };
      r.sum += stars; r.n += 1;
      r.items.unshift({ id, stars, text, at: Date.now(), name: String((await store.getJSON('user:' + winnerId) || {}).name || '').slice(0, 30), title });
      r.items = r.items.slice(0, 50);
      await store.setJSON('reviews:' + sellerId, r);
    });
    await note(sellerId, { type: 'review', title: `ได้รับรีวิว ${stars} ดาว`, body: title, path: '/art/' + id, app: true });
    return { ok: true };
  }
  throw fail(400, 'คำสั่งไม่ถูกต้อง');
}

async function rating(sellerId) {
  const r = await store.getJSON('reviews:' + sellerId);
  return r && r.n ? { avg: Math.round((r.sum / r.n) * 10) / 10, count: r.n, items: r.items.slice(0, 10) } : { avg: 0, count: 0, items: [] };
}

// admin closes a dispute with a note both sides can read
async function resolve(admin, id, resolution) {
  if (!sellers.isAdmin(admin)) throw fail(403, 'เฉพาะแอดมิน');
  const msg = txt(resolution, 400);
  if (!msg) throw fail(400, 'กรุณาใส่ข้อสรุป');
  let a;
  await store.withLock('auction:' + id, async () => {
    a = await store.getJSON('auction:' + id);
    if (!a || !a.dispute) throw fail(404, 'ไม่พบข้อพิพาท');
    if (a.dispute.status === 'resolved') throw fail(400, 'ปิดเรื่องไปแล้ว');
    a.dispute.status = 'resolved'; a.dispute.resolution = msg; a.dispute.resolvedAt = Date.now();
    await store.setJSON('auction:' + id, a);
  });
  await store.srem('disputes', id);
  for (const uid of [a.winnerId, a.sellerId]) await note(uid, { type: 'dispute', title: 'แอดมินสรุปข้อพิพาทแล้ว', body: `${a.title} · ${msg}`, path: '/art/' + id });
  return { ok: true };
}

async function openDisputes() {
  const ids = (await store.smembers('disputes')) || [];
  const rows = await store.mgetJSON(ids.map((i) => 'auction:' + i));
  return rows.filter((a) => a && a.dispute && a.dispute.status === 'open').map((a) => ({
    id: a.id, title: a.title, seller: a.sellerName, buyer: a.winnerName, amount: (a.payment && a.payment.amount) || a.current,
    reason: a.dispute.reason, detail: a.dispute.detail, reply: a.dispute.reply || '', at: a.dispute.at, tracking: (a.payment && a.payment.tracking) || '',
  })).sort((x, y) => x.at - y.at);
}

module.exports = { act, rating, resolve, openDisputes, DISPUTE_REASONS };
