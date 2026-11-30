// Daily housekeeping (Vercel Cron, Hobby allows one run a day):
//  - tell the winner their payment deadline is near
//  - tell the top bidder and people who liked a work that it closes within a day
//  - delete the proof photos of rejected seller applications after RETENTION_DAYS (default 90)
//  - delete payment slips SLIP_RETENTION_DAYS (default 365) after the order finished
const store = require('./store');
const auctionsLib = require('./auctions');
const { notify } = require('./notify');
const files = require('./files');
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');

async function run(now = Date.now()) {
  const out = { payment: 0, closing: 0, purged: 0 };
  out.reminders = await require('./reminders').run(now);
  for (const a of await auctionsLib.listAuctions(now)) {
    if (a.status === 'closed' && a.payment && a.payment.status === 'awaiting' && !a.payment.reminded && a.payment.deadline > now) {
      const hours = Math.max(1, Math.round((a.payment.deadline - now) / 3600e3));
      await store.withLock('auction:' + a.id, async () => { const c = await store.getJSON('auction:' + a.id); c.payment.reminded = now; await store.setJSON('auction:' + a.id, c); });
      await notify(a.winnerId, { type: 'remind', title: 'อย่าลืมโอนเงิน', body: `${a.title} ${baht(a.current)} เหลือเวลาประมาณ ${hours} ชั่วโมง`, path: '/art/' + a.id });
      out.payment++;
    }
    if (a.status === 'open' && !a.hidden && a.endsAt - now > 0 && a.endsAt - now <= 24 * 3600e3 && !a.remind24 && !(a.afterFirstBid && !a.bids.length)) {
      await store.withLock('auction:' + a.id, async () => { const c = await store.getJSON('auction:' + a.id); c.remind24 = now; await store.setJSON('auction:' + a.id, c); });
      const likers = ((await store.smembers('likes:' + a.id)) || []).filter((u) => u !== a.currentBidderId);
      if (a.currentBidderId) await notify(a.currentBidderId, { type: 'closing', title: 'งานที่คุณนำอยู่ใกล้ปิดแล้ว', body: `${a.title} ปิดภายใน 24 ชั่วโมง ตอนนี้ ${baht(a.current)}`, path: '/art/' + a.id });
      for (const u of likers.slice(0, 50)) await notify(u, { type: 'closing', title: 'งานที่คุณกดถูกใจใกล้ปิดแล้ว', body: `${a.title} ปิดภายใน 24 ชั่วโมง`, path: '/art/' + a.id, app: true });
      out.closing++;
    }
  }
  const days = Number(process.env.RETENTION_DAYS) || 90;

  // Payment slips: kept SLIP_RETENTION_DAYS (default 365) after the order finished (received, or shipped if
  // the buyer never confirmed), then deleted. The order record stays. A slip stays while a dispute is open.
  const slipDays = Number(process.env.SLIP_RETENTION_DAYS) || 365;
  out.slips = 0;
  for (const a of await auctionsLib.listAuctions(now)) {
    const p = a.payment;
    if (!p || p.slipPurged || (a.dispute && a.dispute.status === 'open')) continue;
    const doneAt = p.receivedAt || p.shippedAt;
    if (!doneAt || now - doneAt < slipDays * 864e5) continue;
    await store.del('slip:' + a.id);
    if (a.slipUrl) { try { await require('@vercel/blob').del(a.slipUrl); } catch { /* best effort */ } }
    await store.withLock('auction:' + a.id, async () => {
      const c = await store.getJSON('auction:' + a.id);
      if (c && c.payment) { c.payment.slipPurged = now; delete c.slipUrl; await store.setJSON('auction:' + a.id, c); }
    });
    out.slips++;
  }

  out.addresses = await require('./address').purge(await auctionsLib.listAuctions(now), now);

  const ids = (await store.smembers('applicants')) || [];
  const users = (await store.mgetJSON(ids.map((i) => 'user:' + i))).filter(Boolean);
  for (const u of users) {
    if (u.seller && u.seller.status === 'rejected' && u.seller.decidedAt && now - u.seller.decidedAt > days * 864e5 && u.seller.proofCount && !u.seller.proofPurged) {
      for (let n = 0; n < 3; n++) await store.del(`proof:${u.id}:${n}`);
      for (const url of u.seller.proofUrls || []) { try { await require('@vercel/blob').del(url); } catch { /* best effort */ } }
      u.seller.proofCount = 0; u.seller.proofUrls = []; u.seller.proofPurged = now;
      await store.setJSON('user:' + u.id, u);
      out.purged++;
    }
  }
  return out;
}

async function sitemap(base, now = Date.now()) {
  const sellers = require('./sellers');
  const urls = ['/', '/artists', '/how', '/about', '/help', '/terms', '/privacy', '/plans'].map((p) => ({ loc: base + p }));
  const list = (await auctionsLib.listAuctions(now)).filter((a) => !a.hidden);
  const seen = new Set();
  for (const a of list.slice(0, 2000)) {
    urls.push({ loc: base + '/art/' + a.id, mod: new Date(a.createdAt).toISOString().slice(0, 10) });
    if (!seen.has(a.sellerId)) {
      seen.add(a.sellerId);
      const u = await store.getJSON('user:' + a.sellerId);
      const h = u && u.profile && u.profile.handle;
      urls.push({ loc: base + (h ? '/@' + h : '/artist/' + sellers.sellerKey(a.sellerId)) });
    }
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map((u) => `<url><loc>${esc(u.loc)}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n';
}

module.exports = { run, sitemap };
