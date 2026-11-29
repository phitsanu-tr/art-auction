// Perceptual image hash (dHash, 64 bit) computed on the server from the uploaded JPEG, so a seller
// cannot dodge the check by sending a fake hash. Used to refuse a photo that another account already uploaded.
// Only JPEG is hashed (the web app always sends JPEG); other formats are skipped, not rejected.
const jpeg = require('jpeg-js');
const store = require('./store');

const THRESHOLD = Number(process.env.IMG_DUP_DISTANCE) || 5; // bits that may differ and still count as "the same picture"
const KEY = 'ihash:all';
const MAX_ENTRIES = 50000;

function hashDataUrl(dataUrl) {
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  let img;
  try { img = jpeg.decode(Buffer.from(m[1], 'base64'), { useTArray: true, maxResolutionInMP: 16, maxMemoryUsageInMB: 256 }); } catch { return null; }
  const { width: w, height: h, data } = img;
  if (!w || !h) return null;
  const gray = [];
  for (let gy = 0; gy < 8; gy++) {
    const row = [];
    for (let gx = 0; gx < 9; gx++) {
      const x0 = Math.floor((gx * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / 9));
      const y0 = Math.floor((gy * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / 8));
      const sx = Math.max(1, Math.floor((x1 - x0) / 8)), sy = Math.max(1, Math.floor((y1 - y0) / 8));
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) {
        const i = (y * w + x) * 4;
        sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114; n++;
      }
      row.push(sum / n);
    }
    gray.push(row);
  }
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (gray[y][x] > gray[y][x + 1] ? 1n : 0n);
  return bits.toString(16).padStart(16, '0');
}

const pop = (b) => { let n = 0; while (b) { n += Number(b & 1n); b >>= 1n; } return n; };
const dist = (a, b) => pop(BigInt('0x' + a) ^ BigInt('0x' + b));
// A flat or almost flat picture has a meaningless hash; do not compare or store it.
const usable = (h) => !!h && pop(BigInt('0x' + h)) >= 8 && pop(BigInt('0x' + h)) <= 56;

// Returns { tag, dist } for the closest picture uploaded by a different account, or null.
async function findDuplicate(hashes, userId) {
  const list = (await store.getJSON(KEY)) || [];
  let best = null;
  for (const h of hashes) {
    if (!usable(h)) continue;
    for (const [oh, tag, uid] of list) {
      if (uid === userId) continue;
      const d = dist(h, oh);
      if (d <= THRESHOLD && (!best || d < best.dist)) best = { tag, dist: d, hash: h };
    }
  }
  return best;
}

async function register(hashes, tag, userId) {
  const fresh = hashes.filter(usable);
  if (!fresh.length) return;
  await store.withLock('ihash', async () => {
    const list = (await store.getJSON(KEY)) || [];
    for (const h of fresh) if (!list.some(([oh, t]) => oh === h && t === tag)) list.push([h, tag, userId]);
    await store.setJSON(KEY, list.slice(-MAX_ENTRIES));
  });
}

async function forget(tag) {
  await store.withLock('ihash', async () => {
    const list = (await store.getJSON(KEY)) || [];
    await store.setJSON(KEY, list.filter(([, t]) => t !== tag));
  });
}

module.exports = { hashDataUrl, findDuplicate, register, forget, dist, THRESHOLD };
