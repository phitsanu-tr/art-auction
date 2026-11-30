// Follow, like, view counts, comments, reports and the admin queue. Everything here is small and best-effort.
const crypto = require('crypto');
const store = require('./store');
const { fail } = require('./http');
const sellers = require('./sellers');
const auctionsLib = require('./auctions');
const { toView } = require('./view');

const HIDE_AT = () => Number(process.env.REPORT_HIDE_AT) || 3;
const REASONS = ['stolen', 'fake', 'scam', 'abuse', 'other'];
const MAX_COMMENTS = 200;
const newId = () => crypto.randomBytes(4).toString('hex');
const setCount = async (key) => ((await store.smembers(key)) || []).length;

// ---- seller key <-> user ----
async function ensureKey(uid) { const k = sellers.sellerKey(uid); await store.setRaw('sk:' + k, uid); return k; }
async function keyForHandle(h) {
  const uid = /^[a-z0-9][a-z0-9_-]{2,23}$/.test(String(h)) ? await store.getRaw('handle:' + h) : null;
  if (!uid) throw fail(404, 'ไม่พบศิลปิน');
  return ensureKey(uid);
}
async function resolveSeller(key) {
  if (!/^[a-f0-9]{10}$/.test(String(key))) return null;
  let uid = await store.getRaw('sk:' + key);
  if (!uid) { // accounts that listed before the mapping existed
    for (const a of await auctionsLib.listAuctions(Date.now())) if (sellers.sellerKey(a.sellerId) === key) { uid = a.sellerId; break; }
    if (uid) await store.setRaw('sk:' + key, uid);
  }
  return uid ? store.getJSON('user:' + uid) : null;
}

// ---- follow ----
async function followToggle(user, key) {
  const artist = await resolveSeller(key);
  if (!artist) throw fail(404, 'ไม่พบศิลปิน');
  if (artist.id === user.id) throw fail(400, 'ติดตามตัวเองไม่ได้');
  const k = 'followers:' + artist.id;
  const has = ((await store.smembers(k)) || []).includes(user.id);
  if (has) await store.srem(k, user.id); else await store.sadd(k, user.id);
  return { following: !has, followers: await setCount(k) };
}

// ---- like / view ----
async function likeToggle(user, id) {
  await auctionsLib.loadAuction(id);
  const k = 'likes:' + id;
  const has = ((await store.smembers(k)) || []).includes(user.id);
  if (has) { await store.srem(k, user.id); await store.srem('liked:' + user.id, id); } else { await store.sadd(k, user.id); await store.sadd('liked:' + user.id, id); }
  return { liked: !has, likes: await setCount(k) };
}
const viewBump = async (id) => { await auctionsLib.loadAuction(id); return { views: await store.incr('views:' + id) }; };
async function counts(id, viewer) {
  const likes = (await store.smembers('likes:' + id)) || [];
  const cm = (await store.getJSON('comments:' + id)) || [];
  return { views: Number(await store.getRaw('views:' + id)) || 0, likes: likes.length, liked: !!viewer && likes.includes(viewer.id), comments: cm.length };
}

// ---- comments ----
async function listComments(id, viewer, auction) {
  const cm = (await store.getJSON('comments:' + id)) || [];
  return cm.map((c) => ({
    cid: c.cid, name: c.name, pic: c.pic || '', text: c.text, at: c.at, isOwner: c.uid === auction.sellerId,
    mine: !!viewer && c.uid === viewer.id, canDelete: !!viewer && (c.uid === viewer.id || viewer.id === auction.sellerId || sellers.isAdmin(viewer)),
  }));
}
async function addComment(user, id, raw) {
  const a = await auctionsLib.loadAuction(id);
  if (user.blocked) throw fail(403, 'บัญชีของคุณถูกจำกัดสิทธิ์');
  const t = sellers.text(raw, 300);
  if (!t) throw fail(400, 'กรุณาพิมพ์ข้อความ');
  if (await store.hit('cmrate:' + user.id, 60e3) > 6) throw fail(429, 'คอมเมนต์ถี่เกินไป รอสักครู่');
  await store.withLock('comments:' + id, async () => {
    const cm = (await store.getJSON('comments:' + id)) || [];
    cm.push({ cid: newId(), uid: user.id, name: user.sellerName && user.id === a.sellerId ? user.sellerName : user.name, pic: user.pic || '', text: t, at: Date.now() });
    await store.setJSON('comments:' + id, cm.slice(-MAX_COMMENTS));
  });
  if (user.id !== a.sellerId) await require('./notify').notify(a.sellerId, { type: 'comment', title: 'มีความเห็นใหม่ในงานของคุณ', body: `${a.title}: ${t.slice(0, 60)}`, path: '/art/' + id, app: true });
  return listComments(id, user, a);
}
async function deleteComment(user, id, cid) {
  const a = await auctionsLib.loadAuction(id);
  await store.withLock('comments:' + id, async () => {
    const cm = (await store.getJSON('comments:' + id)) || [];
    const c = cm.find((x) => x.cid === cid);
    if (!c) throw fail(404, 'ไม่พบความเห็น');
    if (!(c.uid === user.id || a.sellerId === user.id || sellers.isAdmin(user))) throw fail(403, 'ลบความเห็นนี้ไม่ได้');
    await store.setJSON('comments:' + id, cm.filter((x) => x.cid !== cid));
  });
  return listComments(id, user, a);
}

// ---- reports ----
async function report(user, id, reason, detail) {
  const a = await auctionsLib.loadAuction(id);
  if (a.sellerId === user.id) throw fail(400, 'รายงานงานของตัวเองไม่ได้');
  const why = REASONS.includes(reason) ? reason : 'other';
  const out = await store.withLock('reports:' + id, async () => {
    const r = (await store.getJSON('reports:' + id)) || { by: {} };
    r.by[user.id] = { reason: why, detail: sellers.text(detail, 200), at: Date.now() };
    await store.setJSON('reports:' + id, r);
    return Object.keys(r.by).length;
  });
  await store.sadd('reported', id);
  let hidden = false;
  if (out >= HIDE_AT()) {
    hidden = await store.withLock('auction:' + id, async () => {
      const cur = await store.getJSON('auction:' + id);
      if (!cur || cur.hidden || cur.cleared) return false;
      cur.hidden = true; cur.hiddenBy = 'reports';
      await store.setJSON('auction:' + id, cur);
      return true;
    });
    if (hidden) await require('./notify').notify(a.sellerId, { type: 'report', title: 'งานของคุณถูกซ่อนชั่วคราว', body: `${a.title} มีผู้รายงานหลายคน แอดมินกำลังตรวจสอบ`, path: '/art/' + id });
  }
  return { reported: true, hidden, count: out };
}

// ---- admin ----
const needAdmin = (u) => { if (!sellers.isAdmin(u)) throw fail(403, 'เฉพาะแอดมิน'); };

async function adminQueue(admin) {
  needAdmin(admin);
  const ids = (await store.smembers('applicants')) || [];
  const users = (await store.mgetJSON(ids.map((i) => 'user:' + i))).filter(Boolean);
  const applicants = users.filter((u) => u.seller && ['pending', 'more'].includes(u.seller.status)).sort((a, b) => a.seller.appliedAt - b.seller.appliedAt)
    .map((u) => ({
      uid: u.id, name: u.name, pic: u.pic || '', via: (u.logins || [])[0] || '', legalName: u.seller.legalName, appliedAt: u.seller.appliedAt, status: u.seller.status,
      links: (u.profile && u.profile.links) || {}, proofCount: u.seller.proofCount || 0, dup: (u.seller.flags && u.seller.flags.dup) || null, note: u.seller.note || '',
    }));
  const rids = (await store.smembers('reported')) || [];
  const rows = await store.mgetJSON(rids.map((i) => 'auction:' + i));
  const reports = [];
  for (let i = 0; i < rids.length; i++) {
    const a = rows[i]; if (!a) continue;
    const r = (await store.getJSON('reports:' + rids[i])) || { by: {} };
    const list = Object.values(r.by);
    reports.push({ id: a.id, title: a.title, image: (a.images || [])[0] || '', sellerName: a.sellerName, hidden: !!a.hidden, cleared: !!a.cleared, status: a.status, count: list.length, reasons: [...new Set(list.map((x) => x.reason))], at: Math.max(0, ...list.map((x) => x.at)) });
  }
  reports.sort((x, y) => (y.hidden - x.hidden) || y.at - x.at);
  return { applicants, reports: reports.filter((r) => !r.cleared || r.hidden), disputes: await require('./orders').openDisputes() };
}

async function adminAuction(admin, id, action) {
  needAdmin(admin);
  return store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (!a) throw fail(404, 'ไม่พบงาน');
    if (action === 'restore') { a.hidden = false; a.cleared = true; delete a.hiddenBy; }
    else if (action === 'remove') { a.hidden = true; a.hiddenBy = 'admin'; if (a.status === 'open') a.status = 'no-bids'; }
    else throw fail(400, 'คำสั่งไม่ถูกต้อง');
    await store.setJSON('auction:' + id, a);
    return { ok: true, hidden: !!a.hidden };
  });
}

async function adminBan(admin, uid) {
  needAdmin(admin);
  const u = await store.getJSON('user:' + uid);
  if (!u) throw fail(404, 'ไม่พบผู้ใช้');
  if (sellers.isAdmin(u)) throw fail(400, 'แบนแอดมินไม่ได้');
  u.blocked = true; u.banned = true;
  u.seller = { ...(u.seller || {}), status: 'rejected', note: 'บัญชีถูกระงับ' };
  await store.setJSON('user:' + uid, u);
  const ids = (await store.smembers('auctions')) || [];
  const rows = await store.mgetJSON(ids.map((i) => 'auction:' + i));
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    const a = rows[i];
    if (a && a.sellerId === uid && !a.demo) { await adminAuction(admin, a.id, 'remove'); n++; }
  }
  return { ok: true, removed: n };
}

async function shipAvg(id) {
  const r = await store.getJSON('shipstat:' + id);
  return r && r.n ? { n: r.n, days: Math.round((r.ms / r.n / 864e5) * 10) / 10 } : null;
}

// ---- seller card shown on the auction page and artist page ----
async function sellerCard(sellerId) {
  const u = await store.getJSON('user:' + sellerId);
  if (!u) return null;
  return {
    key: sellers.sellerKey(u.id), name: u.sellerName || u.name, pic: u.pic || '', verified: sellers.isVerified(u),
    followers: await setCount('followers:' + u.id), sold: Number(await store.getRaw('sold:' + u.id)) || 0, lastSale: (await store.getJSON('lastsale:' + u.id)) || null,
    rating: await require('./orders').rating(u.id), ship: await shipAvg(u.id), handle: (u.profile && u.profile.handle) || '', joinedAt: u.createdAt || 0, bio: (u.profile && u.profile.bio) || '', place: (u.profile && u.profile.place) || '', links: sellers.publicLinks(u),
  };
}

// works the person pressed "like" on (still visible ones only)
async function savedList(user, now = Date.now()) {
  const ids = (await store.smembers('liked:' + user.id)) || [];
  const rows = await store.mgetJSON(ids.map((i) => 'auction:' + i));
  const out = [];
  for (let i = 0; i < ids.length; i++) { const a = rows[i]; if (a && !a.hidden) out.push(toView(a, now, user)); }
  return { now, auctions: out.sort((x, y) => (x.status === 'open' ? 0 : 1) - (y.status === 'open' ? 0 : 1) || x.endsAt - y.endsAt) };
}

// numbers an artist sees about their own works
async function myStats(user, now = Date.now()) {
  const mine = (await auctionsLib.listAuctions(now)).filter((a) => a.sellerId === user.id && !a.demo);
  const rows = await Promise.all(mine.map(async (a) => ({
    id: a.id, title: a.title, image: (a.images || [])[0] || '', status: a.status,
    views: Number(await store.getRaw('views:' + a.id)) || 0, likes: await setCount('likes:' + a.id), bids: a.bids.length,
    sold: a.status === 'closed' && a.payment && a.payment.status === 'confirmed' ? (a.payment.amount || a.current) : 0,
  })));
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  const rating = await require('./orders').rating(user.id);
  return { totals: { works: rows.length, views: sum('views'), likes: sum('likes'), bids: sum('bids'), sales: rows.filter((r) => r.sold).length, revenue: sum('sold'), followers: await setCount('followers:' + user.id) }, rating: { avg: rating.avg, count: rating.count }, top: rows.sort((x, y) => y.views - x.views).slice(0, 5) };
}

async function artistList() {
  const all = (await auctionsLib.listAuctions(Date.now())).filter((a) => !a.hidden);
  const by = {};
  for (const a of all) { const r = by[a.sellerId] || (by[a.sellerId] = { name: a.sellerName, n: 0, open: 0 }); r.n++; if (a.status === 'open') r.open++; }
  const ids = Object.keys(by).slice(0, 200);
  const users = await store.mgetJSON(ids.map((i) => 'user:' + i));
  const fol = await Promise.all(ids.map((i) => setCount('followers:' + i)));
  const artists = ids.map((id, i) => {
    const u = users[i];
    return { key: sellers.sellerKey(id), name: (u && (u.sellerName || u.name)) || by[id].name, pic: (u && u.pic) || '', handle: (u && u.profile && u.profile.handle) || '', verified: !!u && sellers.isVerified(u), place: (u && u.profile && u.profile.place) || '', followers: fol[i], works: by[id].n, open: by[id].open };
  }).sort((x, y) => (y.verified - x.verified) || (y.open - x.open) || (y.followers - x.followers));
  return { artists };
}

async function artistPage(key, viewer, now = Date.now()) {
  const u = await resolveSeller(key);
  if (!u) throw fail(404, 'ไม่พบศิลปิน');
  const card = await sellerCard(u.id);
  const all = (await auctionsLib.listAuctions(now)).filter((a) => a.sellerId === u.id);
  const mine = !!viewer && viewer.id === u.id, admin = sellers.isAdmin(viewer);
  const shown = all.filter((a) => !a.hidden || mine || admin);
  const likeCounts = await Promise.all(shown.slice(0, 60).map((a) => setCount('likes:' + a.id)));
  return {
    ...card, now, isMe: mine,
    following: !!viewer && ((await store.smembers('followers:' + u.id)) || []).includes(viewer.id),
    likes: likeCounts.reduce((t, n) => t + n, 0),
    auctions: shown.map((a) => toView(a, now, viewer)),
  };
}

module.exports = { savedList, myStats, keyForHandle, artistList, ensureKey, resolveSeller, followToggle, likeToggle, viewBump, counts, listComments, addComment, deleteComment, report, adminQueue, adminAuction, adminBan, sellerCard, artistPage, REASONS };
