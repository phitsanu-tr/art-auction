// "Remind me before it closes": a person taps the bell on an auction and gets one notification (bell, plus
// email / LINE when they have those) once it has about an hour left.
// Vercel Hobby crons run once a day, so due reminders are also checked whenever someone loads the home
// page or an auction (throttled), and by the daily cron as a backstop. Precision therefore depends on traffic.
const store = require('./store');
const auctionsLib = require('./auctions');
const { notify } = require('./notify');

const LEAD_MS = 3600e3;
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');
const isOpen = (a) => a.status === 'open' && !a.hidden;

async function has(userId, id) { return ((await store.smembers('remind:' + id)) || []).includes(userId); }

async function toggle(user, id, now = Date.now()) {
  const a = await auctionsLib.loadAuction(id, now);
  const k = 'remind:' + id;
  if (await has(user.id, id)) {
    await store.srem(k, user.id);
    if (!((await store.smembers(k)) || []).length) await store.srem('remaids', id);
    return { remind: false };
  }
  if (!isOpen(a) || a.demo) throw require('./http').fail(400, 'งานนี้ตั้งเตือนไม่ได้');
  if (a.sellerId === user.id) throw require('./http').fail(400, 'เจ้าของงานไม่ต้องตั้งเตือน');
  if (a.afterFirstBid && !(a.bids || []).length) throw require('./http').fail(400, 'ยังไม่เริ่มนับถอยหลัง ตั้งเตือนได้หลังมีผู้บิทคนแรก');
  if (a.endsAt - now <= LEAD_MS) throw require('./http').fail(400, 'เหลือเวลาไม่ถึง 1 ชั่วโมงแล้ว');
  await store.sadd(k, user.id); await store.sadd('remaids', id);
  return { remind: true };
}

async function run(now = Date.now()) {
  let sent = 0;
  for (const id of (await store.smembers('remaids')) || []) {
    let a = null;
    try { a = await auctionsLib.loadAuction(id, now); } catch { /* deleted */ }
    const k = 'remind:' + id;
    if (!a || !isOpen(a)) { for (const u of (await store.smembers(k)) || []) await store.srem(k, u); await store.srem('remaids', id); continue; }
    if (a.endsAt - now > LEAD_MS) continue;
    const users = (await store.smembers(k)) || [];
    for (const u of users) await store.srem(k, u);
    await store.srem('remaids', id);
    for (const u of users.slice(0, 200)) { await notify(u, { type: 'closing', title: 'งานที่คุณตั้งเตือนใกล้ปิดแล้ว', body: `${a.title} ราคา ${baht(a.current)} ปิดภายในประมาณ 1 ชั่วโมง`, path: '/art/' + a.id }); sent++; }
  }
  return sent;
}

let last = 0;
async function maybeRun(now = Date.now()) {
  if (now - last < 30e3) return 0;
  last = now;
  try { return await run(now); } catch { return 0; }
}

module.exports = { toggle, has, run, maybeRun, LEAD_MS };
