const { minNextBid, EXTEND_MS } = require('./rules');

// What a viewer is allowed to see of an auction.
function toView(a, now, viewer) {
  const uid = viewer && viewer.id;
  const isSeller = uid === a.sellerId;
  const isWinner = !!uid && uid === a.winnerId;
  const v = {
    id: a.id, type: a.type === 'fixed' ? 'fixed' : 'auction', demo: !!a.demo, title: a.title, desc: a.desc, status: a.status,
    sellerName: a.sellerName, sellerKey: require('./sellers').sellerKey(a.sellerId),
    category: a.category || 'animals', size: a.size || '', material: a.material || '', origin: a.origin || '', imageCount: a.imageCount,
    images: a.images || Array.from({ length: a.imageCount }, (_, i) => `/api/img?id=${a.id}&n=${i}`),
    startPrice: a.startPrice, current: a.current, minStep: a.minStep, minNext: minNextBid(a),
    bidCount: a.bids.length, topBidder: a.currentBidderName || '',
    endsAt: a.endsAt, extendMs: EXTEND_MS, now,
    shipping: a.shipping, remoteExtra: a.remoteExtra,
    buyNow: a.type === 'fixed' ? 0 : a.buyNow || 0, afterFirstBid: !!a.afterFirstBid, runMs: a.afterFirstBid ? a.runMs || 0 : 0, hidden: !!a.hidden,
    bids: a.bids.slice(0, 30).map((b) => ({ name: b.name, amount: b.amount, at: b.at })),
    isSeller, isWinner, youAreTop: !!uid && uid === a.currentBidderId,
  };
  if (a.status === 'closed') {
    v.winnerName = a.winnerName;
    if (isSeller || isWinner) {
      v.payment = {
        status: a.payment.status, deadline: a.payment.deadline, remote: !!a.payment.remote,
        amount: a.payment.amount || 0, tracking: a.payment.tracking || '',
        satang: a.payment.satang || 0, check: (a.payment.check && a.payment.check.status) || '', receivedAt: a.payment.receivedAt || 0,
      };
      if (a.dispute) v.dispute = a.dispute;
      if (a.review) v.review = a.review;
    }
  }
  return v;
}

module.exports = { toView };
