// Seller profile, approval ("verified artist") and admin helpers.
const crypto = require('crypto');
const store = require('./store');
const files = require('./files');
const imghash = require('./imghash');
const { fail } = require('./http');

const sellerKey = (uid) => crypto.createHash('sha256').update(String(uid)).digest('hex').slice(0, 10);
const isAdmin = (u) => !!u && (process.env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(u.id);
// Approval is on in production by default; SELLER_APPROVAL=0 turns it off, =1 turns it on anywhere.
const approvalRequired = () => (process.env.SELLER_APPROVAL === '1' ? true : process.env.SELLER_APPROVAL === '0' ? false : process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production');
const sellerStatus = (u) => (u && u.seller && u.seller.status) || 'none';
const isVerified = (u) => sellerStatus(u) === 'approved' || isAdmin(u);
const canSell = (u) => !approvalRequired() || isVerified(u);

const RESERVED = new Set(['admin', 'administrator', 'review', 'help', 'about', 'how', 'artists', 'artist', 'work', 'works', 'me', 'new', 'edit', 'login', 'logout', 'plans', 'terms', 'privacy', 'api', 'siamcraft', 'support', 'root', 'www', 'system', 'staff']);
const PROOF_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

// One social handle or link -> { label, url } or null. Only facebook / instagram / tiktok / line, only https.
function cleanLink(kind, raw) {
  let v = text(raw, 120);
  if (!v) return null;
  const strip = (s) => s.replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (kind === 'facebook') {
    let path = strip(v).replace(/^(facebook\.com|fb\.com)\//i, '');
    if (/^(facebook|fb)\.com$/i.test(strip(v)) || !/^[A-Za-z0-9._\-/]{3,100}$/.test(path)) throw fail(400, 'ลิงก์ Facebook ไม่ถูกต้อง');
    return { label: path.replace(/^profile\.php$/, 'Facebook'), url: 'https://www.facebook.com/' + path };
  }
  if (kind === 'instagram') {
    let h = strip(v).replace(/^instagram\.com\//i, '').replace(/^@/, '');
    if (!/^[A-Za-z0-9._]{1,30}$/.test(h)) throw fail(400, 'ชื่อ Instagram ไม่ถูกต้อง');
    return { label: '@' + h, url: 'https://www.instagram.com/' + h };
  }
  if (kind === 'tiktok') {
    let h = strip(v).replace(/^tiktok\.com\//i, '').replace(/^@/, '');
    if (!/^[A-Za-z0-9._]{2,30}$/.test(h)) throw fail(400, 'ชื่อ TikTok ไม่ถูกต้อง');
    return { label: '@' + h, url: 'https://www.tiktok.com/@' + h };
  }
  if (kind === 'line') {
    let h = v.replace(/^@/, '');
    if (!/^[A-Za-z0-9._\-]{2,30}$/.test(h)) throw fail(400, 'LINE ID ไม่ถูกต้อง');
    return { label: '@' + h, url: 'https://line.me/R/ti/p/@' + h };
  }
  return null;
}
function cleanLinks(input) {
  const out = {};
  for (const k of ['facebook', 'instagram', 'tiktok', 'line']) {
    const raw = input && input[k];
    if (raw === undefined || raw === null || raw === '') continue;
    const c = cleanLink(k, typeof raw === 'object' ? raw.label || raw.url : raw);
    if (c) out[k] = c;
  }
  return out;
}

// Public profile fields every user may edit (artist page).
async function saveProfile(user, b) {
  const p = user.profile || {};
  if (b.bio !== undefined) {
    const bio = text(b.bio, 400);
    if (bio) p.bio = bio; else delete p.bio;
  }
  if (b.place !== undefined) { const pl = text(b.place, 60); if (pl) p.place = pl; else delete p.place; }
  if (b.links !== undefined) p.links = cleanLinks(b.links);
  if (b.handle !== undefined) {
    const h = String(b.handle || '').trim().replace(/^@/, '').toLowerCase();
    if (h !== (p.handle || '')) {
      if (h) {
        if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(h)) throw fail(400, 'ชื่อลิงก์ใช้ได้เฉพาะ a-z ตัวเลข - _ ยาว 3–24 ตัว');
        if (RESERVED.has(h)) throw fail(400, 'ชื่อนี้สงวนไว้ เลือกชื่ออื่น');
        const owner = await store.getRaw('handle:' + h);
        if (owner && owner !== user.id) throw fail(409, 'ชื่อลิงก์นี้มีคนใช้แล้ว');
        await store.setRaw('handle:' + h, user.id);
      }
      if (p.handle) await store.del('handle:' + p.handle);
      if (h) p.handle = h; else delete p.handle;
    }
  }
  user.profile = p;
  await store.setJSON('user:' + user.id, user);
  return user;
}

// Application to become a verified artist.
async function apply(user, b) {
  if (sellerStatus(user) === 'approved') throw fail(400, 'บัญชีนี้ได้รับการยืนยันแล้ว');
  const links = cleanLinks(b.links || (user.profile && user.profile.links) || {});
  if (!Object.keys(links).length) throw fail(400, 'ใส่ช่องทางโซเชียลอย่างน้อย 1 ช่องทางที่มีงานของคุณ');
  const legalName = text(b.legalName, 80);
  if (legalName.length < 2) throw fail(400, 'กรุณาใส่ชื่อ-นามสกุลจริง');
  const proof = Array.isArray(b.proof) ? b.proof : [];
  if (proof.length < 1 || proof.length > 3) throw fail(400, 'ต้องแนบรูปงานคู่กับกระดาษเขียนมือ 1–3 รูป');
  for (const im of proof) if (typeof im !== 'string' || im.length > 800000 || !PROOF_RE.test(im)) throw fail(400, 'รูปหลักฐานไม่ถูกต้องหรือใหญ่เกินไป');

  const proofUrls = [];
  for (let i = 0; i < proof.length; i++) proofUrls.push(await files.saveProof(user.id, i, proof[i]));
  const hashes = proof.map(imghash.hashDataUrl).filter(Boolean);
  const dup = hashes.length ? await imghash.findDuplicate(hashes, user.id) : null;
  await imghash.register(hashes, 'proof:' + user.id, user.id);

  user.profile = { ...(user.profile || {}), links };
  user.seller = {
    status: 'pending', appliedAt: Date.now(), legalName, proofCount: proof.length,
    proofUrls: proofUrls.some(Boolean) ? proofUrls : undefined,
    flags: dup ? { dup: { tag: dup.tag, dist: dup.dist } } : {},
  };
  await store.setJSON('user:' + user.id, user);
  await store.sadd('applicants', user.id);
  return user;
}

async function decide(admin, uid, decision, note) {
  if (!isAdmin(admin)) throw fail(403, 'เฉพาะแอดมิน');
  const u = await store.getJSON('user:' + uid);
  if (!u || !u.seller) throw fail(404, 'ไม่พบผู้สมัคร');
  const msg = text(note, 300);
  const at = Date.now();
  if (decision === 'approve') { u.seller.status = 'approved'; u.seller.decidedAt = at; delete u.seller.note; }
  else if (decision === 'reject') { u.seller.status = 'rejected'; u.seller.decidedAt = at; u.seller.note = msg || 'ไม่ผ่านการตรวจสอบ'; }
  else if (decision === 'more') { u.seller.status = 'more'; u.seller.decidedAt = at; u.seller.note = msg || 'กรุณาส่งข้อมูลเพิ่มเติม'; }
  else throw fail(400, 'คำสั่งไม่ถูกต้อง');
  await store.setJSON('user:' + uid, u);
  const { notify } = require('./notify');
  await notify(uid, decision === 'approve'
    ? { type: 'seller', title: 'บัญชีศิลปินของคุณได้รับการยืนยันแล้ว', body: 'ลงงานขายได้เลย', path: '/sell' }
    : { type: 'seller', title: decision === 'reject' ? 'ใบสมัครศิลปินไม่ผ่านการตรวจสอบ' : 'ขอข้อมูลเพิ่มเติมสำหรับใบสมัครศิลปิน', body: u.seller.note, path: '/account/verify' });
  return u;
}

// What the owner sees about their own seller state.
const sellerInfo = (u) => ({
  status: sellerStatus(u), approvalRequired: approvalRequired(), canSell: canSell(u), isAdmin: isAdmin(u),
  note: (u.seller && u.seller.note) || '', legalName: (u.seller && u.seller.legalName) || '', appliedAt: (u.seller && u.seller.appliedAt) || 0,
});

const publicLinks = (u) => (u && u.profile && u.profile.links) || {};

module.exports = { sellerKey, isAdmin, approvalRequired, sellerStatus, isVerified, canSell, cleanLinks, saveProfile, apply, decide, sellerInfo, publicLinks, text };
