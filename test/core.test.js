const test = require('node:test');
const assert = require('node:assert');
const { crc16, buildPayload, isValidPhone } = require('../lib/promptpay');
const rules = require('../lib/rules');

const mk = (over = {}) => ({
  id: 'a', sellerId: 's', status: 'open', startPrice: 400, current: 400, minStep: 10,
  bids: [], currentBidderId: null, endsAt: 1_000_000, ...over,
});
const u = (id) => ({ id, name: id });

test('crc16 matches the CCITT-FALSE check value', () => {
  assert.strictEqual(crc16('123456789'), '29B1');
});

test('promptpay payload has correct structure and checksum', () => {
  const p = buildPayload('0812345678', 1300);
  assert.ok(p.startsWith('000201010212'));
  assert.ok(p.includes('0016A000000677010111'));
  assert.ok(p.includes('01130066812345678'));
  assert.ok(p.includes('5802TH') && p.includes('5303764'));
  assert.ok(p.includes('54071300.00'));
  assert.strictEqual(p.slice(-4), crc16(p.slice(0, -4)));
});

test('promptpay rejects bad phone numbers', () => {
  assert.strictEqual(isValidPhone('0812345678'), true);
  assert.strictEqual(isValidPhone('081234567'), false);
  assert.strictEqual(isValidPhone('1812345678'), false);
  assert.throws(() => buildPayload('123', 100));
});

test('bid must end in 0', () => {
  assert.strictEqual(rules.validateBid(mk(), u('b'), 455, 0), 'ราคาต้องลงท้ายด้วยเลข 0');
  assert.strictEqual(rules.validateBid(mk(), u('b'), 450, 0), null);
});

test('first bid may equal the start price, later bids must beat current by the step', () => {
  assert.strictEqual(rules.validateBid(mk(), u('b'), 400, 0), null);
  const a = mk({ current: 500, currentBidderId: 'c', bids: [{}] });
  assert.match(rules.validateBid(a, u('b'), 500, 0), /ต้องบิทอย่างน้อย ฿510/);
  assert.strictEqual(rules.validateBid(a, u('b'), 510, 0), null);
});

test('seller, top bidder, blocked users and closed auctions are rejected', () => {
  assert.match(rules.validateBid(mk(), u('s'), 450, 0), /ผู้ขาย/);
  const a = mk({ current: 500, currentBidderId: 'b', bids: [{}] });
  assert.match(rules.validateBid(a, u('b'), 600, 0), /สูงสุดอยู่แล้ว/);
  assert.match(rules.validateBid(mk(), { id: 'x', blocked: true }, 450, 0), /จำกัดสิทธิ์/);
  assert.match(rules.validateBid(mk(), u('b'), 450, 1_000_000), /ปิดแล้ว/);
  assert.match(rules.validateBid(mk({ status: 'closed' }), u('b'), 450, 0), /ปิดแล้ว/);
});

test('a bid in the last 5 minutes extends the end time by 5 minutes', () => {
  const now = 1_000_000 - 60_000;
  const { auction, extended } = rules.applyBid(mk(), u('b'), 450, now);
  assert.strictEqual(extended, true);
  assert.strictEqual(auction.endsAt, now + rules.EXTEND_MS);
});

test('a bid with plenty of time left does not extend', () => {
  const now = 1_000_000 - 3_600_000;
  const { auction, extended } = rules.applyBid(mk({ endsAt: 1_000_000 }), u('b'), 450, now);
  assert.strictEqual(extended, false);
  assert.strictEqual(auction.endsAt, 1_000_000);
});

test('finalize picks the top bidder and starts a 24h payment window', () => {
  const a = mk({ bids: [{}], current: 450, currentBidderId: 'b', currentBidderName: 'b' });
  assert.strictEqual(rules.finalize(a, 999_999), false);
  assert.strictEqual(rules.finalize(a, 1_000_000), true);
  assert.strictEqual(a.status, 'closed');
  assert.strictEqual(a.winnerId, 'b');
  assert.strictEqual(a.payment.deadline, 1_000_000 + rules.PAY_WINDOW_MS);
});

test('finalize with no bids ends without a winner', () => {
  const a = mk();
  rules.finalize(a, 1_000_000);
  assert.strictEqual(a.status, 'no-bids');
});
