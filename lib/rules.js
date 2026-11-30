// Pure auction rules. No I/O, so they are easy to test.
const EXTEND_MS = 3 * 60 * 1000; // bid in the last 3 minutes => 3 more minutes
const PAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_STEP = 50; // each new bid must beat the price by at least this (stored per auction; older auctions keep theirs). Prices still end in 0.
const MAX_PRICE = 1000000;

function minNextBid(a) {
  return a.bids.length ? a.current + a.minStep : a.startPrice;
}

// Returns an error message (Thai) or null when the bid is acceptable.
function validateBid(a, user, amount, now) {
  if (a.demo) return 'นี่คืองานตัวอย่าง ยังไม่เปิดให้บิทจริง';
  if (a.hidden) return 'งานนี้ถูกซ่อนชั่วคราว ยังบิทไม่ได้';
  if (a.type === 'fixed') return 'งานนี้ขายราคาคงที่ กด "ซื้อเลย" แทนการบิท';
  if (a.status !== 'open' || now >= a.endsAt) return 'ประมูลนี้ปิดแล้ว';
  if (user.blocked) return 'บัญชีของคุณถูกจำกัดสิทธิ์การบิท';
  if (user.id === a.sellerId) return 'ผู้ขายบิทงานของตัวเองไม่ได้';
  if (!Number.isInteger(amount) || amount <= 0) return 'ราคาไม่ถูกต้อง';
  if (amount > MAX_PRICE) return 'ราคาสูงเกินกำหนด';
  if (amount % 10 !== 0) return 'ราคาต้องลงท้ายด้วยเลข 0';
  if (user.id === a.currentBidderId) return 'คุณเป็นผู้บิทสูงสุดอยู่แล้ว';
  const min = minNextBid(a);
  if (amount < min) return 'ต้องบิทอย่างน้อย ฿' + min;
  if (a.buyNow && amount >= a.buyNow) return 'ราคานี้ถึงราคาซื้อเลยแล้ว กด "ซื้อเลย" ฿' + a.buyNow + ' แทน';
  return null;
}

// Fixed-price listings: the first buyer gets it. Returns an error message (Thai) or null.
function validateBuy(a, user, now) {
  if (a.demo) return 'นี่คืองานตัวอย่าง ยังไม่เปิดให้ซื้อจริง';
  if (a.hidden) return 'งานนี้ถูกซ่อนชั่วคราว ยังซื้อไม่ได้';
  if (a.type !== 'fixed' && !a.buyNow) return 'งานนี้เป็นการประมูล ต้องบิท';
  if (a.type !== 'fixed' && a.current >= a.buyNow && a.bids.length) return 'ราคาบิดถึงราคาซื้อเลยแล้ว';
  if (a.status !== 'open' || now >= a.endsAt) return 'งานนี้ขายแล้วหรือหมดเวลาแล้ว';
  if (user.blocked) return 'บัญชีของคุณถูกจำกัดสิทธิ์ เพราะไม่ได้ชำระเงินหลายครั้ง';
  if (user.id === a.sellerId) return 'ผู้ขายซื้องานของตัวเองไม่ได้';
  return null;
}

// The buyer takes the work: it closes at once and enters the normal pay -> confirm -> ship flow.
function applyBuy(a, user, now) {
  const price = a.type === 'fixed' ? a.price : a.buyNow;
  a.bids = [{ uid: user.id, name: user.name, amount: price, at: now }].concat(a.type === 'fixed' ? [] : a.bids);
  a.current = price;
  a.currentBidderId = user.id; a.currentBidderName = user.name;
  a.status = 'closed'; a.winnerId = user.id; a.winnerName = user.name; a.soldAt = now;
  a.payment = { status: 'awaiting', deadline: now + PAY_WINDOW_MS };
  return a;
}

// A fixed-price work whose buyer did not pay goes back on sale for another 7 days.
function relist(a, now) {
  a.lastUnpaid = { uid: a.winnerId, at: now };
  a.status = 'open'; a.bids = []; a.current = a.price; a.currentBidderId = null; a.currentBidderName = '';
  delete a.winnerId; delete a.winnerName; delete a.payment; delete a.soldAt; delete a.slipUrl;
  a.endsAt = now + 7 * 864e5;
  return a;
}

// Mutates and returns { auction, extended }.
function applyBid(a, user, amount, now) {
  // "countdown starts at the first bid": the end time is set when the first bid arrives
  if (a.afterFirstBid && !a.bids.length) a.endsAt = Math.min(a.endsAt, now + (a.runMs || 48 * 36e5));
  a.bids.unshift({ uid: user.id, name: user.name, amount, at: now });
  a.current = amount;
  a.currentBidderId = user.id;
  a.currentBidderName = user.name;
  let extended = false;
  if (a.endsAt - now <= EXTEND_MS) {
    a.endsAt = now + EXTEND_MS;
    extended = true;
  }
  return { auction: a, extended };
}

// Proxy bid: a bidder may leave a maximum (a.proxy[uid] = { max, name }). Other bidders never see it.
// A maximum can only go up. It must be at least the bid placed now, a multiple of 10, and below the buy-now price.
function validateProxyMax(a, amount, max) {
  if (max === undefined || max === null || max === '') return null;
  const m = Number(max);
  if (!Number.isInteger(m) || m % 10 !== 0) return 'ราคาสูงสุดต้องลงท้ายด้วยเลข 0';
  if (m < amount) return 'ราคาสูงสุดต้องไม่ต่ำกว่าราคาที่บิทตอนนี้';
  if (m > MAX_PRICE) return 'ราคาสูงเกินกำหนด';
  if (a.buyNow && m >= a.buyNow) return 'ราคาสูงสุดต้องต่ำกว่าราคาซื้อเลย ฿' + a.buyNow;
  return null;
}

function setProxy(a, user, max) {
  a.proxy = a.proxy || {};
  const cur = a.proxy[user.id];
  if (!cur || Number(max) > cur.max) a.proxy[user.id] = { max: Number(max), name: user.name };
  return a;
}

// Lets proxy bidders answer outbids one step at a time until nobody can go higher. Mutates a.
// Returns the number of automatic bids placed.
function runProxies(a, now) {
  a.proxy = a.proxy || {};
  let n = 0;
  for (let i = 0; i < 500; i++) {
    let best = null;
    for (const [uid, p] of Object.entries(a.proxy)) {
      if (uid === a.currentBidderId || p.max <= a.current) continue;
      if (!best || p.max > best.p.max) best = { uid, p };
    }
    if (!best) break;
    const amount = Math.min(best.p.max, a.current + a.minStep);
    if (a.buyNow && amount >= a.buyNow) break;
    applyBid(a, { id: best.uid, name: best.p.name }, amount, now);
    n++;
  }
  return n;
}

// Lazily closes an auction once its time is up. Returns true if it changed.
function finalize(a, now) {
  if (a.status !== 'open' || now < a.endsAt) return false;
  if (a.bids.length) {
    a.status = 'closed';
    a.winnerId = a.currentBidderId;
    a.winnerName = a.currentBidderName;
    a.payment = { status: 'awaiting', deadline: a.endsAt + PAY_WINDOW_MS };
  } else {
    a.status = 'no-bids';
  }
  return true;
}

module.exports = { EXTEND_MS, PAY_WINDOW_MS, MIN_STEP, MAX_PRICE, minNextBid, validateBid, validateBuy, applyBuy, relist, applyBid, finalize, validateProxyMax, setProxy, runProxies };
