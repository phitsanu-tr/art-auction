const crypto = require('crypto');
const store = require('./store');
const rules = require('./rules');
const { fail } = require('./http');
const files = require('./files');
const demo = require('./demo');
const imghash = require('./imghash');
const sellers = require('./sellers');

const DUP_MSG = 'รูปนี้ตรงกับงานที่บัญชีอื่นอัปโหลดไว้แล้ว ถ้าเป็นงานของคุณจริงให้ติดต่อแอดมินเพื่อยืนยัน';
// Refuses a photo another account already uploaded. Returns the hashes so the caller can register them.
async function checkImages(images, userId) {
  const hashes = images.map(imghash.hashDataUrl).filter(Boolean);
  if (hashes.length && (await imghash.findDuplicate(hashes, userId))) throw fail(409, DUP_MSG);
  return hashes;
}

const newId = () => crypto.randomBytes(5).toString('hex').slice(0, 8);
// Work links: 6 characters of time (seconds since 2026-01-01, base 36) + 6 random characters, e.g. 0a3k9xf7q2mz.
// Old 8-character hex links keep working. The existence check at creation is the real uniqueness guarantee.
const EPOCH = Date.UTC(2026, 0, 1) / 1000;
function newWorkId(now = Date.now()) {
  const t = Math.max(0, Math.floor(now / 1000) - EPOCH).toString(36).padStart(6, '0').slice(-6);
  let r = ''; for (let i = 0; i < 6; i++) r += crypto.randomInt(36).toString(36);
  return t + r;
}

// Reads an auction and closes it if its time is up (under a lock, so it happens once).
async function loadAuction(id, now = Date.now()) {
  if (!/^(?:[0-9a-z]{12}|[a-f0-9]{8})$/.test(String(id))) throw fail(404, 'ไม่พบประมูลนี้');
  let a = await store.getJSON('auction:' + id);
  if (!a || (a.demo && !demo.demoOn())) throw fail(404, 'ไม่พบประมูลนี้');
  if (a.status === 'open' && now >= a.endsAt) {
    let closedNow = false;
    a = await store.withLock('auction:' + id, async () => {
      const cur = await store.getJSON('auction:' + id);
      if (!cur) throw fail(404, 'ไม่พบประมูลนี้');
      if (rules.finalize(cur, now)) { await store.setJSON('auction:' + id, cur); closedNow = true; }
      return cur;
    });
    if (closedNow) { await require('./notify').events.closed(a); await require('./realtime').auctionChanged(id); }
  }
  return a;
}

const monthKey = (now) => new Date(now).toISOString().slice(0, 7);

function quotaLimit(user) {
  return require('./plans').limitFor(user);
}

async function quotaUsed(user, now) {
  return Number(await store.getRaw(`quota:${user.id}:${monthKey(now)}`)) || 0;
}

// Optional short facts about the work (size, material, origin).
const FACTS = ['size', 'material', 'origin', 'technique'];
// pick-one facts: stored only when the value is one of the allowed keys
const ENUMS = {
  kind: ['original', 'edition', 'reproduction'], // original one-off / limited edition / reproduction
  condition: ['new', 'likenew', 'used'],
  shipDays: ['1', '2', '3', '5', '7'],
};
function cleanEnum(k, v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (!ENUMS[k].includes(s)) throw fail(400, 'ตัวเลือก ' + k + ' ไม่ถูกต้อง');
  return s;
}
function cleanYear(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (!/^\d{4}$/.test(s) || Number(s) < 1900 || Number(s) > 2700) throw fail(400, 'ปีที่ทำต้องเป็นตัวเลข 4 หลัก เช่น 2569');
  return s;
}
function cleanFact(v) {
  const s = String(v == null ? '' : v).trim();
  if (s.length > 60) throw fail(400, 'ข้อความขนาด/วัสดุ/แหล่งที่มา ยาวเกิน 60 ตัวอักษร');
  return s;
}

// sea-glass sub-categories first (the original niche), then general art & craft
const CATEGORIES = ['animals', 'jelly', 'frame', 'jewelry', 'painting', 'drawing', 'craft', 'clay', 'print', 'other'];
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

async function createAuction(user, input, now = Date.now()) {
  if (!sellers.canSell(user)) throw fail(403, 'บัญชีของคุณยังไม่ได้รับการยืนยันเป็นศิลปิน กรุณาสมัครที่หน้าโปรไฟล์ก่อน');
  if (user.payMethod === 'qr' ? !user.hasQr : !user.promptpay) throw fail(400, 'กรุณาตั้งวิธีรับเงิน (เบอร์ PromptPay หรือรูป QR) ในหน้าโปรไฟล์ก่อนเปิดประมูล');

  const title = String(input.title || '').trim();
  const desc = String(input.desc || '').trim();
  if (title.length < 2 || title.length > 80) throw fail(400, 'ชื่อผลงานต้องยาว 2–80 ตัวอักษร');
  if (desc.length > 1000) throw fail(400, 'รายละเอียดยาวเกินไป');
  const fixed = input.type === 'fixed';
  const startPrice = Number(fixed && input.price !== undefined ? input.price : input.startPrice);
  if (!Number.isInteger(startPrice) || startPrice < 10 || startPrice > rules.MAX_PRICE || startPrice % 10)
    throw fail(400, fixed ? 'ราคาขายต้องลงท้ายด้วย 0' : 'ราคาเริ่มต้นต้องลงท้ายด้วย 0');
  const fixed2 = !fixed && input.afterFirstBid === true;
  const endsAt = fixed2 ? now + 14 * 864e5 : Number(input.endsAt);
  if (!(endsAt >= now + 10 * 60e3 && endsAt <= now + 14 * 864e5)) throw fail(400, fixed ? 'เวลาที่ลงขายต้องอยู่ระหว่าง 10 นาที ถึง 14 วันจากตอนนี้' : 'เวลาปิดประมูลต้องอยู่ระหว่าง 10 นาที ถึง 14 วันจากตอนนี้');
  const shipping = input.shipping === undefined ? 100 : Number(input.shipping);
  const remoteExtra = input.remoteExtra === undefined ? 30 : Number(input.remoteExtra);
  for (const n of [shipping, remoteExtra]) if (!Number.isInteger(n) || n < 0 || n > 1000) throw fail(400, 'ค่าจัดส่งไม่ถูกต้อง');
  const images = Array.isArray(input.images) ? input.images : [];
  if (images.length < 1 || images.length > 5) throw fail(400, 'ต้องมีรูป 1–5 รูป');
  for (const im of images) if (typeof im !== 'string' || im.length > 800000 || !IMG_RE.test(im)) throw fail(400, 'รูปภาพไม่ถูกต้องหรือใหญ่เกินไป');

  let buyNow = 0;
  if (!fixed && input.buyNow !== undefined && input.buyNow !== null && input.buyNow !== '') {
    buyNow = Number(input.buyNow);
    if (!Number.isInteger(buyNow) || buyNow % 10 || buyNow <= startPrice + rules.MIN_STEP || buyNow > rules.MAX_PRICE) throw fail(400, 'ราคาซื้อเลยต้องลงท้ายด้วย 0 และสูงกว่าราคาเริ่มต้น');
  }
  const runHours = [24, 48, 72].includes(Number(input.runHours)) ? Number(input.runHours) : 48;
  // Reserve this month's slot before the expensive part (photos). Two uploads racing each other used to read
  // the same count and both pass the plan limit; INCR makes the check atomic. Give the slot back on failure.
  const qk = `quota:${user.id}:${monthKey(now)}`;
  const used = await store.incr(qk);
  if (used > quotaLimit(user)) { await store.decr(qk); throw fail(403, 'ครบจำนวนประมูลของแพ็กเกจในเดือนนี้แล้ว'); }
  try {
    const hashes = await checkImages(images, user.id);

    let id = newWorkId(now);
    for (let i = 0; i < 8 && (await store.getJSON('auction:' + id)); i++) id = newWorkId(now); // never reuse a link that already exists
    if (await store.getJSON('auction:' + id)) throw fail(503, 'สร้างลิงก์ไม่สำเร็จ กรุณาลองอีกครั้ง');
    const a = {
      id, sellerId: user.id, sellerName: user.sellerName || user.name, title, desc,
      category: CATEGORIES.includes(input.category) ? input.category : 'other',
      imageCount: images.length, startPrice, current: startPrice, minStep: rules.MIN_STEP,
      currentBidderId: null, currentBidderName: '', bids: [],
      endsAt, status: 'open', shipping, remoteExtra, createdAt: now,
    };
    if (fixed) { a.type = 'fixed'; a.price = startPrice; }
    if (buyNow) a.buyNow = buyNow;
    if (fixed2) { a.afterFirstBid = true; a.runMs = runHours * 36e5; }
    for (const k of FACTS) { const v = cleanFact(input[k]); if (v) a[k] = v; }
    for (const k of Object.keys(ENUMS)) { const v = cleanEnum(k, input[k]); if (v) a[k] = v; }
    { const y = cleanYear(input.year); if (y) a.year = y; }
    a.images = [];
    for (let i = 0; i < images.length; i++) a.images.push(await files.saveArtwork(id, i, images[i]));
    await store.setJSON('auction:' + id, a);
    await store.sadd('auctions', id);
    await imghash.register(hashes, id, user.id);
    await require('./social').ensureKey(user.id);
    return a;
  } catch (e) {
    await store.decr(qk);
    throw e;
  }
}

// ---- seller edits ----
// Without bids: title, description, category and photos can change. With bids: only a note appended to the
// description (the work buyers bid on must not change under them). Price and end time never change.
async function rebuildImages(a, keep, add) {
  const out = [];
  for (const i of keep) {
    const cur = a.images && a.images[i];
    if (cur && /^https:\/\//.test(cur)) out.push({ url: cur });
    else {
      const img = await files.readArtworkFromRedis(a.id, i);
      if (img) out.push({ data: `data:${img.type};base64,${img.buf.toString('base64')}` });
    }
  }
  for (const d of add) out.push({ data: d });
  if (out.length < 1 || out.length > 5) throw fail(400, 'ต้องมีรูป 1–5 รูป');
  const urls = [];
  for (let n = 0; n < out.length; n++) {
    if (out[n].url) { urls.push(out[n].url); continue; }
    let u = await files.saveArtwork(a.id, n, out[n].data);
    if (u.startsWith('/')) u += '&v=' + Date.now(); // new URL so browsers do not show the old cached photo
    urls.push(u);
  }
  for (let n = out.length; n < a.imageCount; n++) await store.del(`img:${a.id}:${n}`);
  a.images = urls; a.imageCount = urls.length;
}

async function ownOpenAuction(user, id, now) {
  await loadAuction(id, now); // 404 if missing, closes it if due
  const a = await store.getJSON('auction:' + id);
  if (!a || a.demo) throw fail(404, 'ไม่พบประมูลนี้');
  if (a.sellerId !== user.id) throw fail(403, 'เฉพาะผู้ขายเท่านั้น');
  return a;
}

async function updateAuction(user, id, input, now = Date.now()) {
  await ownOpenAuction(user, id, now);
  return store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (a.status !== 'open' || now >= a.endsAt) throw fail(400, 'ประมูลปิดแล้ว แก้ไขไม่ได้');
    if (a.bids.length) {
      const extra = String(input.appendDesc || '').trim();
      if (!extra) throw fail(400, 'มีคนบิทแล้ว เพิ่มได้เฉพาะข้อความต่อท้ายรายละเอียด');
      const stamp = new Date(now).toLocaleDateString('th-TH', { dateStyle: 'medium' });
      const next = (a.desc ? a.desc + '\n\n' : '') + `เพิ่มเติม (${stamp}): ${extra}`;
      if (next.length > 1500) throw fail(400, 'รายละเอียดยาวเกินไป');
      a.desc = next;
      // public record of everything the seller changed after the first bid
      a.editLog = (a.editLog || []).concat([{ at: now, text: extra.slice(0, 300), bids: a.bids.length, price: a.current }]).slice(-20);
    } else {
      if (input.title !== undefined) {
        const title = String(input.title).trim();
        if (title.length < 2 || title.length > 80) throw fail(400, 'ชื่อผลงานต้องยาว 2–80 ตัวอักษร');
        a.title = title;
      }
      if (input.desc !== undefined) {
        const desc = String(input.desc).trim();
        if (desc.length > 1000) throw fail(400, 'รายละเอียดยาวเกินไป');
        a.desc = desc;
      }
      if (CATEGORIES.includes(input.category)) a.category = input.category;
      for (const k of FACTS) if (input[k] !== undefined) { const v = cleanFact(input[k]); if (v) a[k] = v; else delete a[k]; }
      for (const k of Object.keys(ENUMS)) if (input[k] !== undefined) { const v = cleanEnum(k, input[k]); if (v) a[k] = v; else delete a[k]; }
      if (input.year !== undefined) { const y = cleanYear(input.year); if (y) a.year = y; else delete a.year; }
      if (a.type === 'fixed' && input.price !== undefined) {
        const price = Number(input.price);
        if (!Number.isInteger(price) || price < 10 || price > rules.MAX_PRICE || price % 10) throw fail(400, 'ราคาขายต้องลงท้ายด้วย 0');
        a.price = a.startPrice = a.current = price;
      }
      if (a.type !== 'fixed') {
        if (input.buyNow !== undefined) {
          const raw = input.buyNow;
          if (raw === null || raw === '' || raw === 0) delete a.buyNow;
          else {
            const n = Number(raw);
            if (!Number.isInteger(n) || n % 10 || n <= a.startPrice + rules.MIN_STEP || n > rules.MAX_PRICE) throw fail(400, 'ราคาซื้อเลยต้องลงท้ายด้วย 0 และสูงกว่าราคาเริ่มต้นอย่างน้อย ' + (rules.MIN_STEP + 10) + ' บาท');
            a.buyNow = n;
          }
        }
        if (input.afterFirstBid !== undefined) {
          if (input.afterFirstBid === true) {
            const h = [24, 48, 72].includes(Number(input.runHours)) ? Number(input.runHours) : 48;
            a.afterFirstBid = true; a.runMs = h * 36e5; a.endsAt = now + 14 * 864e5;
          } else if (a.afterFirstBid) { delete a.afterFirstBid; delete a.runMs; a.endsAt = now + 7 * 864e5; }
        }
      }
      if (input.keep !== undefined || input.add !== undefined) {
        const keep = Array.isArray(input.keep) ? input.keep : [];
        const add = Array.isArray(input.add) ? input.add : [];
        if (!keep.every((i) => Number.isInteger(i) && i >= 0 && i < a.imageCount) || new Set(keep).size !== keep.length) throw fail(400, 'รายการรูปไม่ถูกต้อง');
        for (const im of add) if (typeof im !== 'string' || im.length > 800000 || !IMG_RE.test(im)) throw fail(400, 'รูปภาพไม่ถูกต้องหรือใหญ่เกินไป');
        const hs = await checkImages(add, a.sellerId);
        await rebuildImages(a, keep, add);
        await imghash.register(hs, id, a.sellerId);
      }
    }
    await store.setJSON('auction:' + id, a);
    return a;
  });
}

// Only a work nobody has bid on can be removed. The monthly slot it used is given back.
async function deleteAuction(user, id, now = Date.now()) {
  await ownOpenAuction(user, id, now);
  return store.withLock('auction:' + id, async () => {
    const a = await store.getJSON('auction:' + id);
    if (a.bids.length) throw fail(400, 'มีคนบิทแล้ว ลบไม่ได้');
    await store.del('auction:' + id);
    await store.srem('auctions', id);
    await imghash.forget(id);
    for (let n = 0; n < a.imageCount; n++) await store.del(`img:${id}:${n}`);
    const qk = `quota:${user.id}:${monthKey(a.createdAt)}`;
    if (Number(await store.getRaw(qk)) > 0) await store.decr(qk);
    return { ok: true };
  });
}

async function listAuctions(now = Date.now()) {
  await demo.ensureDemo(now);
  const ids = (await store.smembers('auctions')) || [];
  const rows = await store.mgetJSON(ids.map((id) => 'auction:' + id)); // one round trip, not one per auction
  const all = [];
  for (let i = 0; i < ids.length; i++) {
    const a = rows[i];
    if (!a || (a.demo && !demo.demoOn())) continue;
    if (a.status === 'open' && now >= a.endsAt) { // time is up: close it under the lock (rare)
      try { all.push(await loadAuction(ids[i], now)); } catch { /* skip broken */ }
    } else all.push(a);
  }
  return all.sort((x, y) => y.createdAt - x.createdAt);
}

module.exports = { newWorkId, CATEGORIES, loadAuction, createAuction, updateAuction, deleteAuction, listAuctions, quotaLimit, quotaUsed, IMG_RE };
