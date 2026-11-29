// First-pass checks on a transfer slip. This does NOT prove money arrived (only the bank can); it catches the
// cheap tricks: no slip QR, a malformed QR, and the same slip reused on another work.
const jpeg = require('jpeg-js');
const jsQR = require('jsqr');
const store = require('./store');
const { crc16 } = require('./promptpay');

// Unique satang per pending order of one seller, so the seller can match the exact amount in the bank app.
// Default: on in production, off elsewhere; UNIQUE_SATANG=1/0 forces it.
const satangOn = () => (process.env.UNIQUE_SATANG === '1' ? true : process.env.UNIQUE_SATANG === '0' ? false : process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production');

function parseTlv(str) {
  const out = []; let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) return null;
    const len = Number(str.slice(i + 2, i + 4));
    if (!Number.isInteger(len)) return null;
    const v = str.slice(i + 4, i + 4 + len);
    if (v.length !== len) return null;
    out.push([str.slice(i, i + 2), v]); i += 4 + len;
  }
  return out;
}

// Thai bank slip "verify" QR: tag 00 holds {00 api id, 01 sending bank, 02 transaction ref}; tag 91 is the CRC.
function parseSlipQr(text) {
  const top = parseTlv(String(text || ''));
  if (!top) return null;
  const root = top.find(([id]) => id === '00');
  const sub = root && parseTlv(root[1]);
  const ref = sub && (sub.find(([id]) => id === '02') || [])[1];
  if (!ref) return null;
  const bank = (sub.find(([id]) => id === '01') || [])[1] || '';
  const crc = top.find(([id]) => id === '91');
  let crcOk = null;
  if (crc) { const at = text.lastIndexOf('9104'); crcOk = at >= 0 && crc16(text.slice(0, at + 4)) === String(crc[1]).toUpperCase(); }
  return { bank, ref, crcOk };
}

function readQr(dataUrl) {
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return { reason: 'format' };
  try {
    const img = jpeg.decode(Buffer.from(m[1], 'base64'), { useTArray: true, maxMemoryUsageInMB: 160 });
    const code = jsQR(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height);
    return code ? { text: code.data } : { reason: 'noqr' };
  } catch { return { reason: 'error' }; }
}

// -> { status: 'ok' | 'dup' | 'noqr' | 'badqr' | 'skip', ref? }. Never throws.
async function analyze(dataUrl, auctionId) {
  const r = readQr(dataUrl);
  if (r.reason === 'format' || r.reason === 'error') return { status: 'skip' };
  if (r.reason === 'noqr') return { status: 'noqr' };
  const q = parseSlipQr(r.text);
  if (!q || q.crcOk === false) return { status: 'badqr' };
  const key = `slipref:${q.bank}:${q.ref}`;
  const used = await store.getRaw(key);
  if (used && used !== auctionId) return { status: 'dup', ref: q.ref, other: used };
  if (!used) await store.setRaw(key, auctionId);
  return { status: 'ok', ref: q.ref };
}

module.exports = { satangOn, parseSlipQr, readQr, analyze };
