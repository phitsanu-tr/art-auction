const { minNextBid, EXTEND_MS } = require('./rules');

// Bidder names are shown partly hidden to other people: "ต้นกล้า" -> "ต้น***". The seller sees real names.
function maskName(n) {
  const c = Array.from(String(n || '').trim());
  if (!c.length) return '';
  return c.slice(0, Math.min(3, Math.max(1, c.length - 1))).join('') + '***';
}

// What a viewer is allowed to see of an auction.
function toView(a, now, viewer) {
  const uid = viewer && viewer.id;
  const isSeller = uid === a.sellerId;
  const isWinner = !!uid && uid === a.winnerId;
  const v = {
    id: a.id, type: a.type === 'fixed' ? 'fixed' : 'auction', demo: !!a.demo, title: a.title, desc: a.desc, status: a.status,
    sellerName: a.sellerName, sellerKey: require('./sellers').sellerKey(a.sellerId),
    category: a.category || 'animals', size: a.size || '', material: a.material || '', origin: a.origin || '',
    technique: a.technique || '', year: a.year || '', condition: a.condition || '', kind: a.kind || '', shipDays: a.shipDays || '', imageCount: a.imageCount,
    images: a.images || Array.from({ length: a.imageCount }, (_, i) => `/api/img?id=${a.id}&n=${i}`),
    startPrice: a.startPrice, current: a.current, minStep: a.minStep, minNext: minNextBid(a),
    bidCount: a.bids.length, bidders: new Set(a.bids.map((b) => b.uid || b.name)).size, topBidder: isSeller ? a.currentBidderName || '' : maskName(a.currentBidderName),
    editLog: (a.editLog || []).map((e) => ({ at: e.at, text: e.text })),
    endsAt: a.endsAt, extendMs: EXTEND_MS, now,
    shipping: a.shipping, remoteExtra: a.remoteExtra,
    buyNow: a.type === 'fixed' ? 0 : a.buyNow || 0, afterFirstBid: !!a.afterFirstBid, runMs: a.afterFirstBid ? a.runMs || 0 : 0, hidden: !!a.hidden,
    bids: a.bids.slice(0, 30).map((b) => ({ name: isSeller ? b.name : maskName(b.name), amount: b.amount, at: b.at, mine: !!uid && b.uid === uid })),
    youBid: !!uid && a.bids.some((b) => b.uid === uid),
    isSeller, isWinner, youAreTop: !!uid && uid === a.currentBidderId,
  };
  if (a.status === 'closed') {
    v.winnerName = isSeller || isWinner ? a.winnerName : maskName(a.winnerName);
    if (isSeller || isWinner) {
      v.payment = {
        status: a.payment.status, deadline: a.payment.deadline, remote: !!a.payment.remote,
        amount: a.payment.amount || 0, tracking: a.payment.tracking || '',
        satang: a.payment.satang || 0, check: (a.payment.check && a.payment.check.status) || '', receivedAt: a.payment.receivedAt || 0,
        addressAt: a.payment.addressAt || 0, addrRequired: !!a.payment.addrRequired,
      };
      if (a.dispute) v.dispute = a.dispute;
      if (a.review) v.review = a.review;
    }
  }
  return v;
}

module.exports = { toView, maskName };
