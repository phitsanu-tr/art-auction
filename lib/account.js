// PDPA: export everything we hold about a person, and delete the account.
// Orders that are finished are kept (anonymised) as transaction / dispute records; the person's own
// identifiers, payout details, proof photos and logins are removed.
const store = require('./store');
const { fail } = require('./http');
const sellers = require('./sellers');
const auctionsLib = require('./auctions');
const notify = require('./notify');
const GONE = 'ผู้ใช้ที่ลบบัญชี';

const strip = (u) => { const o = { ...u }; delete o.payQrUrl; if (o.seller) { o.seller = { ...o.seller }; delete o.seller.proofUrls; } return o; };

async function exportData(user) {
  const all = await auctionsLib.listAuctions(Date.now());
  const mine = all.filter((a) => a.sellerId === user.id).map((a) => ({ id: a.id, title: a.title, desc: a.desc, type: a.type, status: a.status, startPrice: a.startPrice, current: a.current, createdAt: a.createdAt, endsAt: a.endsAt, bids: a.bids.length, dispute: a.dispute || null, review: a.review || null }));
  const bought = all.filter((a) => a.winnerId === user.id).map((a) => ({ id: a.id, title: a.title, amount: a.current, status: a.payment && a.payment.status, tracking: (a.payment && a.payment.tracking) || '', dispute: a.dispute || null, review: a.review || null }));
  const bids = [];
  for (const a of all) for (const b of a.bids) if (b.userId === user.id || b.uid === user.id) bids.push({ auction: a.id, title: a.title, amount: b.amount, at: b.at });
  return {
    exportedAt: new Date().toISOString(),
    note: 'ข้อมูลของคุณที่ SiamCraft เก็บไว้ (ไม่รวมรูปภาพ)',
    account: strip(user),
    listings: mine, purchases: bought, bids,
    notifications: ((await store.getJSON('notif:' + user.id)) || { items: [] }).items,
    following: undefined,
    reviewsReceived: (await store.getJSON('reviews:' + user.id)) || null,
    shippingSender: (await store.getJSON('sender:' + user.id)) || null,
    likedWorks: (await store.smembers('liked:' + user.id)) || [],
  };
}

// returns [] when deletion is allowed, otherwise human-readable reasons
async function blockers(user) {
  const out = [];
  if (sellers.isAdmin(user)) out.push('บัญชีแอดมินลบเองไม่ได้');
  for (const a of await auctionsLib.listAuctions(Date.now())) {
    if (a.sellerId === user.id && a.status === 'open' && a.bids.length) out.push(`งาน “${a.title}” กำลังประมูลและมีผู้บิดแล้ว`);
    if (a.status === 'open' && a.currentBidderId === user.id) out.push(`คุณเป็นผู้บิดสูงสุดในงาน “${a.title}”`);
    if (a.status === 'closed' && a.payment && (a.sellerId === user.id || a.winnerId === user.id)) {
      if (['awaiting', 'reported'].includes(a.payment.status)) out.push(`คำสั่งซื้อ “${a.title}” ยังไม่เสร็จสิ้น`);
      if (a.dispute && a.dispute.status === 'open') out.push(`ข้อพิพาทของ “${a.title}” ยังเปิดอยู่`);
    }
  }
  return out;
}

async function rmBlob(url) { if (!url) return; try { await require('@vercel/blob').del(url); } catch { /* best effort */ } }

async function deleteAccount(user, confirmText) {
  if (String(confirmText || '').trim() !== 'ลบบัญชี') throw fail(400, 'พิมพ์คำว่า ลบบัญชี เพื่อยืนยัน');
  const why = await blockers(user);
  if (why.length) { const e = fail(409, 'ยังลบบัญชีไม่ได้: ' + why[0]); e.reasons = why; throw e; }
  const id = user.id;
  // listings: remove untouched open ones, anonymise the rest and take them off the public site
  for (const a of await auctionsLib.listAuctions(Date.now())) {
    if (a.sellerId === id && a.status === 'open' && !a.bids.length) { try { await auctionsLib.deleteAuction(user, a.id); } catch { /* fall through to hide */ } continue; }
    if (a.sellerId !== id && a.winnerId !== id && !a.bids.some((b) => b.userId === id || b.uid === id)) continue;
    await store.withLock('auction:' + a.id, async () => {
      const c = await store.getJSON('auction:' + a.id);
      if (!c) return;
      if (c.sellerId === id) { c.sellerName = GONE; c.hidden = true; c.hiddenBy = 'deleted'; }
      if (c.winnerId === id) c.winnerName = GONE;
      if (c.currentBidderId === id) c.currentBidderName = GONE;
      for (const b of c.bids) if (b.userId === id || b.uid === id) b.name = GONE;
      await store.setJSON('auction:' + c.id, c);
    });
  }
  // files
  for (let n = 0; n < 3; n++) { await store.del(`proof:${id}:${n}`); }
  for (const u of (user.seller && user.seller.proofUrls) || []) await rmBlob(u);
  await store.del('sender:' + id);
  await store.del('payqr:' + id); await rmBlob(user.payQrUrl);
  // links to the person
  const h = user.profile && user.profile.handle; if (h) await store.del('handle:' + h);
  await store.del('sk:' + sellers.sellerKey(id));
  for (const [p, pid] of Object.entries(user.pids || {})) await store.del(`ident:${p}:${pid}`);
  if (user.email) await store.del('ident:email:' + user.email);
  if (user.lineUserId) await store.del('ident:line:' + user.lineUserId);
  await store.srem('applicants', id);
  for (const k of ['notif:', 'followers:', 'liked:', 'reviews:']) await store.del(k + id);
  // tombstone: keeps only what stops a banned or struck person from simply starting over
  await store.setJSON('user:' + id, { id, deleted: true, deletedAt: Date.now(), strikes: user.strikes || 0, blocked: !!user.blocked, banned: !!user.banned, plan: 'free', createdAt: user.createdAt || 0 });
  return { ok: true };
}

module.exports = { exportData, deleteAccount, blockers, GONE };
