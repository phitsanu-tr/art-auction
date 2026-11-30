// Shipping address, collected from the buyer AFTER they report the transfer (pay first, then address).
// Stored apart from the auction record (key addr:<id>) so it never leaks through a normal auction view,
// shown only to the buyer and (once the payment is confirmed) the seller, and deleted ADDRESS_RETENTION_DAYS
// (default 90) after the order finished.
const store = require('./store');
const { fail } = require('./http');

const txt = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const note = (...a) => require('./notify').notify(...a);

function clean(b) {
  const name = txt(b.name, 60), line = txt(b.line, 200), province = txt(b.province, 40);
  const phone = String(b.phone || '').replace(/\D/g, '');
  const zip = String(b.zip || '').replace(/\D/g, '');
  if (name.length < 2) throw fail(400, 'กรุณาใส่ชื่อผู้รับ');
  if (!/^0\d{8,9}$/.test(phone)) throw fail(400, 'เบอร์โทรไม่ถูกต้อง (ขึ้นต้นด้วย 0 จำนวน 9-10 หลัก)');
  if (line.length < 8) throw fail(400, 'กรุณาใส่ที่อยู่ให้ครบ (บ้านเลขที่ ถนน แขวง/ตำบล เขต/อำเภอ)');
  if (province.length < 2) throw fail(400, 'กรุณาใส่จังหวัด');
  if (!/^\d{5}$/.test(zip)) throw fail(400, 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
  return { name, phone, line, province, zip };
}

async function save(user, id, b) {
  const addr = clean(b || {});
  let title = '', sellerId = '', first = false;
  await store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (!a || a.status !== 'closed' || !a.payment) throw fail(400, 'รายการนี้ยังไม่มีคำสั่งซื้อ');
    if (user.id !== a.winnerId) throw fail(403, 'เฉพาะผู้ซื้อเท่านั้น');
    const p = a.payment;
    if (!['reported', 'confirmed'].includes(p.status)) throw fail(400, 'แจ้งที่อยู่ได้หลังแจ้งโอนเงินแล้ว');
    if (p.shippedAt) throw fail(400, 'ศิลปินส่งของแล้ว แก้ที่อยู่ไม่ได้');
    if (p.addrPurged) throw fail(400, 'ที่อยู่ถูกลบตามระยะเวลาเก็บข้อมูลแล้ว');
    title = a.title; sellerId = a.sellerId; first = !p.addressAt;
    p.addressAt = Date.now();
    await store.setJSON('addr:' + id, { ...addr, at: p.addressAt });
    await store.setJSON('auction:' + id, a);
  });
  if (b.remember) { const u = await store.getJSON('user:' + user.id); if (u) { u.savedAddress = addr; await store.setJSON('user:' + u.id, u); } }
  else if (b.remember === false) { const u = await store.getJSON('user:' + user.id); if (u && u.savedAddress) { delete u.savedAddress; await store.setJSON('user:' + u.id, u); } }
  await note(sellerId, { type: 'address', title: first ? 'ผู้ซื้อกรอกที่อยู่จัดส่งแล้ว' : 'ผู้ซื้อแก้ที่อยู่จัดส่ง', body: title, path: '/art/' + id });
  await require('./realtime').auctionChanged(id);
  return { ok: true, addressAt: Date.now() };
}

// buyer: always (to edit); seller: only after confirming the money
async function read(user, id) {
  const a = await store.getJSON('auction:' + id);
  if (!a || !a.payment) return { address: null };
  const isWinner = user.id === a.winnerId, isSeller = user.id === a.sellerId;
  if (!isWinner && !(isSeller && a.payment.status === 'confirmed')) return { address: null };
  const address = a.payment.addrPurged ? null : await store.getJSON('addr:' + id);
  const out = { address: address || null };
  if (isWinner && !address) { const u = await store.getJSON('user:' + user.id); out.saved = (u && u.savedAddress) || null; }
  return out;
}

async function nudge(user, id) {
  let title = '', winnerId = '';
  await store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (!a || !a.payment || a.status !== 'closed') throw fail(400, 'รายการนี้ยังไม่มีคำสั่งซื้อ');
    if (user.id !== a.sellerId) throw fail(403, 'เฉพาะผู้ขายเท่านั้น');
    if (a.payment.status !== 'confirmed') throw fail(400, 'ยืนยันรับเงินก่อนจึงเตือนได้');
    if (a.payment.addressAt) throw fail(400, 'ผู้ซื้อกรอกที่อยู่แล้ว');
    title = a.title; winnerId = a.winnerId;
  });
  if (await store.hit('nudge:' + id, 12 * 3600e3) > 1) throw fail(429, 'เตือนไปแล้ว ลองใหม่อีกครั้งภายหลัง (เตือนได้ทุก 12 ชั่วโมง)');
  await note(winnerId, { type: 'address', title: 'ศิลปินรอที่อยู่จัดส่งของคุณ', body: `${title} · กรุณากรอกที่อยู่เพื่อให้ศิลปินส่งของ`, path: '/art/' + id });
  return { ok: true };
}

// housekeeping (cron): delete addresses after the order finished + retention days
// Artist's own sender details for the parcel label. Private (key sender:<id>), never part of the public profile.
async function senderGet(user) { return (await store.getJSON('sender:' + user.id)) || { name: '', phone: '', line: '' }; }
async function senderSave(user, b) {
  const name = txt(b.name, 60), line = txt(b.line, 200), phone = String(b.phone || '').replace(/\D/g, '');
  if (phone && !/^0\d{8,9}$/.test(phone)) throw fail(400, 'เบอร์โทรไม่ถูกต้อง (ขึ้นต้นด้วย 0 จำนวน 9-10 หลัก)');
  if (!name && !phone && !line) { await store.del('sender:' + user.id); return { name: '', phone: '', line: '' }; }
  const v = { name, phone, line };
  await store.setJSON('sender:' + user.id, v);
  return v;
}

async function purge(auctions, now = Date.now()) {
  const days = Number(process.env.ADDRESS_RETENTION_DAYS) || 90;
  let n = 0;
  for (const a of auctions) {
    const p = a.payment;
    if (!p || !p.addressAt || p.addrPurged || (a.dispute && a.dispute.status === 'open')) continue;
    const doneAt = p.receivedAt || p.shippedAt;
    if (!doneAt || now - doneAt < days * 864e5) continue;
    await store.del('addr:' + a.id);
    await store.withLock('auction:' + a.id, async () => { const c = await store.getJSON('auction:' + a.id); if (c && c.payment) { c.payment.addrPurged = now; await store.setJSON('auction:' + a.id, c); } });
    n++;
  }
  return n;
}

module.exports = { senderGet, senderSave, clean, save, read, nudge, purge };
