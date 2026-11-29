const crypto = require('crypto');
const store = require('./store');
const rules = require('./rules');
const { fail } = require('./http');
const files = require('./files');
const demo = require('./demo');

const newId = () => crypto.randomBytes(5).toString('hex').slice(0, 8);

// Reads an auction and closes it if its time is up (under a lock, so it happens once).
async function loadAuction(id, now = Date.now()) {
  if (!/^[a-f0-9]{8}$/.test(String(id))) throw fail(404, 'ไม่พบประมูลนี้');
  let a = await store.getJSON('auction:' + id);
  if (!a || (a.demo && !demo.demoOn())) throw fail(404, 'ไม่พบประมูลนี้');
  if (a.status === 'open' && now >= a.endsAt) {
    a = await store.withLock('auction:' + id, async () => {
      const cur = await store.getJSON('auction:' + id);
      if (rules.finalize(cur, now)) await store.setJSON('auction:' + id, cur);
      return cur;
    });
  }
  return a;
}

const monthKey = (now) => new Date(now).toISOString().slice(0, 7);

function quotaLimit(user) {
  const n = (k, d) => Number(process.env[k]) || d;
  if (user.plan === 'premium') return n('PREMIUM_AUCTIONS_PER_MONTH', 100);
  if (user.plan === 'standard') return n('STANDARD_AUCTIONS_PER_MONTH', 20);
  return n('FREE_AUCTIONS_PER_MONTH', 3);
}

async function quotaUsed(user, now) {
  return Number(await store.getRaw(`quota:${user.id}:${monthKey(now)}`)) || 0;
}

const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

async function createAuction(user, input, now = Date.now()) {
  if (!user.promptpay) throw fail(400, 'กรุณาตั้งเบอร์ PromptPay ในหน้าโปรไฟล์ก่อนเปิดประมูล');
  const used = await quotaUsed(user, now);
  if (used >= quotaLimit(user)) throw fail(403, 'ครบจำนวนประมูลของแพ็กเกจในเดือนนี้แล้ว');

  const title = String(input.title || '').trim();
  const desc = String(input.desc || '').trim();
  if (title.length < 2 || title.length > 80) throw fail(400, 'ชื่อผลงานต้องยาว 2–80 ตัวอักษร');
  if (desc.length > 1000) throw fail(400, 'รายละเอียดยาวเกินไป');
  const startPrice = Number(input.startPrice);
  if (!Number.isInteger(startPrice) || startPrice < 10 || startPrice > rules.MAX_PRICE || startPrice % 10)
    throw fail(400, 'ราคาเริ่มต้นต้องลงท้ายด้วย 0');
  const endsAt = Number(input.endsAt);
  if (!(endsAt >= now + 10 * 60e3 && endsAt <= now + 14 * 864e5)) throw fail(400, 'เวลาปิดประมูลต้องอยู่ระหว่าง 10 นาที ถึง 14 วันจากตอนนี้');
  const shipping = input.shipping === undefined ? 100 : Number(input.shipping);
  const remoteExtra = input.remoteExtra === undefined ? 30 : Number(input.remoteExtra);
  for (const n of [shipping, remoteExtra]) if (!Number.isInteger(n) || n < 0 || n > 1000) throw fail(400, 'ค่าจัดส่งไม่ถูกต้อง');
  const images = Array.isArray(input.images) ? input.images : [];
  if (images.length < 1 || images.length > 4) throw fail(400, 'ต้องมีรูป 1–4 รูป');
  for (const im of images) if (typeof im !== 'string' || im.length > 700000 || !IMG_RE.test(im)) throw fail(400, 'รูปภาพไม่ถูกต้องหรือใหญ่เกินไป');

  const id = newId();
  const a = {
    id, sellerId: user.id, sellerName: user.sellerName || user.name, title, desc,
    category: ['animals', 'jelly', 'frame', 'jewelry'].includes(input.category) ? input.category : 'animals',
    imageCount: images.length, startPrice, current: startPrice, minStep: rules.MIN_STEP,
    currentBidderId: null, currentBidderName: '', bids: [],
    endsAt, status: 'open', shipping, remoteExtra, createdAt: now,
  };
  a.images = [];
  for (let i = 0; i < images.length; i++) a.images.push(await files.saveArtwork(id, i, images[i]));
  await store.setJSON('auction:' + id, a);
  await store.sadd('auctions', id);
  await store.setRaw(`quota:${user.id}:${monthKey(now)}`, String(used + 1));
  return a;
}

async function listAuctions(now = Date.now()) {
  await demo.ensureDemo(now);
  const ids = (await store.smembers('auctions')) || [];
  const all = [];
  for (const id of ids) {
    try { all.push(await loadAuction(id, now)); } catch { /* skip broken */ }
  }
  return all.sort((x, y) => y.createdAt - x.createdAt);
}

module.exports = { loadAuction, createAuction, listAuctions, quotaLimit, quotaUsed, IMG_RE };
