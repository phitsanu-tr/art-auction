// Image storage. With BLOB_READ_WRITE_TOKEN set (Vercel Blob store connected) images go to Blob;
// otherwise they stay in Redis / memory so local dev and tests work with no setup.
const store = require('./store');

let injected = null; // tests can inject a fake client
const useBlob = () => !!injected || !!process.env.BLOB_READ_WRITE_TOKEN;
const blob = () => injected || require('@vercel/blob');

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function parse(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  return { type: m[1], buf: Buffer.from(m[2], 'base64') };
}

// Returns the URL the browser should use for this artwork photo.
async function saveArtwork(auctionId, n, dataUrl) {
  if (!useBlob()) {
    await store.setRaw(`img:${auctionId}:${n}`, dataUrl);
    return `/api/img?id=${auctionId}&n=${n}`;
  }
  const { type, buf } = parse(dataUrl);
  const r = await blob().put(`art/${auctionId}/${n}.${EXT[type]}`, buf, {
    access: 'public', addRandomSuffix: true, contentType: type, cacheControlMaxAge: 31536000,
  });
  return r.url;
}

// Slips are never sent to browsers by URL: the URL is kept server-side and the file is proxied
// to the seller and winner only. Returns the blob URL, or null when kept in Redis.
async function saveSlip(auctionId, dataUrl) {
  if (!useBlob()) {
    await store.setRaw('slip:' + auctionId, dataUrl);
    return null;
  }
  const { type, buf } = parse(dataUrl);
  const r = await blob().put(`slip/${auctionId}/${EXT[type]}`, buf, {
    access: 'public', addRandomSuffix: true, contentType: type,
  });
  return r.url;
}

async function readSlip(auction) {
  if (auction.slipUrl) {
    const r = await fetch(auction.slipUrl);
    if (!r.ok) return null;
    return { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await r.arrayBuffer()) };
  }
  return parse(await store.getRaw('slip:' + auction.id));
}

// A seller's own bank "receive money" QR picture. Like slips, never exposed by URL:
// the server proxies it to the seller and to the winner of one of their closed auctions.
async function saveQr(userId, dataUrl) {
  if (!useBlob()) {
    await store.setRaw('payqr:' + userId, dataUrl);
    return null;
  }
  const { type, buf } = parse(dataUrl);
  const r = await blob().put(`payqr/${userId.replace(/[^A-Za-z0-9_-]/g, '_')}/${EXT[type]}`, buf, {
    access: 'public', addRandomSuffix: true, contentType: type,
  });
  return r.url;
}

async function readQr(user) {
  if (user.payQrUrl) {
    const r = await fetch(user.payQrUrl);
    if (!r.ok) return null;
    return { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await r.arrayBuffer()) };
  }
  return parse(await store.getRaw('payqr:' + user.id));
}

// Seller application proof photos (a photo of the work next to a handwritten note, work in progress).
// Never exposed by URL: only an admin can read them through the server.
async function saveProof(userId, n, dataUrl) {
  if (!useBlob()) {
    await store.setRaw(`proof:${userId}:${n}`, dataUrl);
    return null;
  }
  const { type, buf } = parse(dataUrl);
  const r = await blob().put(`proof/${userId.replace(/[^A-Za-z0-9_-]/g, '_')}/${n}.${EXT[type]}`, buf, {
    access: 'public', addRandomSuffix: true, contentType: type,
  });
  return r.url;
}

async function readProof(user, n) {
  const u = user.seller && user.seller.proofUrls && user.seller.proofUrls[n];
  if (u) {
    const r = await fetch(u);
    if (!r.ok) return null;
    return { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await r.arrayBuffer()) };
  }
  return parse(await store.getRaw(`proof:${user.id}:${n}`));
}

async function readArtworkFromRedis(auctionId, n) {
  return parse(await store.getRaw(`img:${auctionId}:${n}`));
}

module.exports = { saveProof, readProof, saveArtwork, saveSlip, readSlip, saveQr, readQr, readArtworkFromRedis, useBlob, _inject: (c) => { injected = c; } };
