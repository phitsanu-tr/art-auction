// Notifications: always an in-app entry (the bell), plus email (Resend) and LINE push when the person
// has that channel, it is configured, and they have not turned it off. Best-effort: a failed send never
// breaks a bid or a payment.
const crypto = require('crypto');
const store = require('./store');
const { sendMail } = require('./mailer');

const KEEP = 40;
const emailOn = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
const lineBotOn = () => !!process.env.LINE_MESSAGING_TOKEN;
const base = () => (process.env.BASE_URL || '').replace(/\/$/, '');
const within = (p, ms = 4500) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const prefs = (u) => ({ email: !(u.notify && u.notify.email === false), line: !(u.notify && u.notify.line === false) });

async function addInApp(userId, n) {
  await store.withLock('notif:' + userId, async () => {
    const cur = (await store.getJSON('notif:' + userId)) || { items: [] };
    cur.items.unshift({ id: crypto.randomBytes(4).toString('hex'), at: Date.now(), type: n.type, title: n.title, body: n.body || '', path: n.path || '/account/notifications', read: false });
    cur.items = cur.items.slice(0, KEEP);
    await store.setJSON('notif:' + userId, cur);
  });
}

// n: { type, title, body, path, app: true => bell only (no email / LINE) }
async function notify(userId, n) {
  try {
    if (!userId) return;
    const user = await store.getJSON('user:' + userId);
    if (!user) return; // demo sellers and unknown ids have no account
    await addInApp(userId, n);
    if (n.app) return;
    const link = base() + (n.path || '/account/notifications');
    const text = `${n.title}\n${n.body || ''}${base() ? '\n' + link : ''}`.trim();
    const p = prefs(user);
    const jobs = [];
    if (emailOn() && user.email && p.email) jobs.push(within(sendMail(user.email, `SiamCraft · ${n.title}`, text)));
    if (lineBotOn() && user.lineUserId && p.line) {
      jobs.push(within(fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.LINE_MESSAGING_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: user.lineUserId, messages: [{ type: 'text', text: text.slice(0, 1800) }] }),
      })));
    }
    await Promise.allSettled(jobs);
  } catch { /* never break the caller */ }
}

const url = (a) => '/art/' + a.id;
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');

const events = {
  outbid: (a, prevId) => notify(prevId, { type: 'outbid', title: 'มีคนบิดแซงคุณ', body: `${a.title} ตอนนี้ ${baht(a.current)}`, path: url(a) }),
  newBid: (a) => notify(a.sellerId, { type: 'bid', title: 'มีคนบิดงานของคุณ', body: `${a.title} ${baht(a.current)} โดย ${a.currentBidderName}`, path: url(a), app: a.bids.length > 1 }),
  bought: async (a) => {
    await notify(a.winnerId, { type: 'won', title: 'คุณซื้องานสำเร็จ', body: `${a.title} ${baht(a.current)} กรุณาโอนภายใน 24 ชั่วโมง`, path: url(a) });
    await notify(a.sellerId, { type: 'sold', title: 'มีคนซื้องานของคุณแล้ว', body: `${a.title} ${baht(a.current)} ผู้ซื้อ ${a.winnerName}`, path: url(a) });
  },
  closed: async (a) => {
    if (a.status === 'closed') {
      await notify(a.winnerId, { type: 'won', title: 'คุณชนะการประมูล', body: `${a.title} ${baht(a.current)} กรุณาโอนภายใน 24 ชั่วโมง`, path: url(a) });
      await notify(a.sellerId, { type: 'sold', title: 'ประมูลของคุณปิดแล้ว มีผู้ชนะ', body: `${a.title} ${baht(a.current)} ผู้ชนะ ${a.winnerName}`, path: url(a) });
    } else {
      await notify(a.sellerId, { type: 'nobids', title: a.type === 'fixed' ? 'ประกาศขายหมดเวลาโดยไม่มีผู้ซื้อ' : 'ประมูลปิดโดยไม่มีผู้บิด', body: a.title, path: url(a), app: true });
    }
  },
  reported: (a) => notify(a.sellerId, { type: 'paid', title: 'ผู้ชนะแจ้งโอนแล้ว', body: `${a.title} กรุณาตรวจสลิปและยืนยัน`, path: url(a) }),
  confirmed: (a) => notify(a.winnerId, { type: 'confirmed', title: 'ผู้ขายยืนยันรับเงินแล้ว', body: a.title, path: url(a) }),
  shipped: (a) => notify(a.winnerId, { type: 'shipped', title: 'ผู้ขายส่งของแล้ว', body: `${a.title} เลขพัสดุ ${a.payment.tracking}`, path: url(a) }),
};

async function list(userId) {
  const cur = (await store.getJSON('notif:' + userId)) || { items: [] };
  return { items: cur.items, unread: cur.items.filter((i) => !i.read).length };
}
async function unreadCount(userId) { return (await list(userId)).unread; }
async function markAllRead(userId) {
  await store.withLock('notif:' + userId, async () => {
    const cur = (await store.getJSON('notif:' + userId)) || { items: [] };
    cur.items.forEach((i) => { i.read = true; });
    await store.setJSON('notif:' + userId, cur);
  });
}

module.exports = { notify, events, list, unreadCount, markAllRead, emailOn, lineBotOn, prefs };
