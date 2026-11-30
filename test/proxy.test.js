// Proxy bids (a maximum the system raises step by step) and slip retention in cron.
const test = require('node:test');
const assert = require('node:assert');
process.env.DEMO_DATA = '0';
delete process.env.UPSTASH_REDIS_REST_URL;
const store = require('../lib/store');
const rules = require('../lib/rules');
const cron = require('../lib/cron');

const mk = (now) => ({
  id: 'p1', sellerId: 's', sellerName: 'S', title: 'T', type: 'auction', status: 'open',
  startPrice: 1000, current: 1000, minStep: 50, bids: [], currentBidderId: null, currentBidderName: '',
  endsAt: now + 2 * 36e5, proxy: {},
});
const u = (id) => ({ id, name: 'n' + id });

test('a proxy bidder answers an outbid, one step at a time, up to the maximum', () => {
  const now = Date.now();
  const a = mk(now);
  rules.applyBid(a, u('A'), 1000, now);
  rules.setProxy(a, u('A'), 1500);
  assert.strictEqual(rules.runProxies(a, now), 0);
  rules.applyBid(a, u('B'), 1050, now);
  rules.setProxy(a, u('B'), 1100); // B's maximum ties A's answer, so A wins
  rules.runProxies(a, now);
  assert.strictEqual(a.current, 1100);
  assert.strictEqual(a.currentBidderId, 'A');
});

test('two proxies climb until the higher one wins at the lower maximum', () => {
  const now = Date.now();
  const a = mk(now);
  rules.applyBid(a, u('A'), 1000, now);
  rules.setProxy(a, u('A'), 1500);
  rules.applyBid(a, u('B'), 1050, now);
  rules.setProxy(a, u('B'), 1400);
  rules.runProxies(a, now);
  assert.strictEqual(a.current, 1400);
  assert.strictEqual(a.currentBidderId, 'A');
  assert.strictEqual(a.proxy.A.max, 1500); // A keeps room above B's maximum
});

test('a maximum can only go up and must be valid', () => {
  const a = mk(Date.now());
  assert.match(rules.validateProxyMax(a, 1000, 900), /ไม่ต่ำกว่า/);
  assert.match(rules.validateProxyMax(a, 1000, 1005), /เลข 0/);
  assert.strictEqual(rules.validateProxyMax(a, 1000, 1200), null);
  assert.strictEqual(rules.validateProxyMax(a, 1000, undefined), null);
  rules.setProxy(a, u('A'), 1500);
  rules.setProxy(a, u('A'), 1200);
  assert.strictEqual(a.proxy.A.max, 1500);
});

test('a proxy never goes past the buy-now price', () => {
  const now = Date.now();
  const a = mk(now);
  a.buyNow = 1300;
  rules.applyBid(a, u('A'), 1000, now);
  rules.setProxy(a, u('A'), 1200);
  rules.applyBid(a, u('B'), 1050, now);
  rules.setProxy(a, u('B'), 1250);
  rules.runProxies(a, now);
  assert.ok(a.current < 1300);
});

test('payment slips are deleted after SLIP_RETENTION_DAYS (365) and the order stays', async () => {
  store._resetMemory();
  const now = Date.now();
  const old = now - 400 * 864e5;
  const recent = now - 10 * 864e5;
  const mkAuction = (id, receivedAt) => ({ ...mk(now), id, status: 'closed', winnerId: 'W', payment: { status: 'confirmed', receivedAt } });
  await store.setJSON('auction:oldslip1', mkAuction('oldslip1', old));
  await store.setJSON('auction:newslip1', mkAuction('newslip1', recent));
  await store.sadd('auctions', 'oldslip1');
  await store.sadd('auctions', 'newslip1');
  await store.setRaw('slip:oldslip1', 'data:image/png;base64,AAAA');
  await store.setRaw('slip:newslip1', 'data:image/png;base64,BBBB');
  const out = await cron.run(now);
  assert.strictEqual(out.slips, 1);
  assert.strictEqual(await store.getRaw('slip:oldslip1'), null);
  assert.ok(await store.getRaw('slip:newslip1'));
  const o = await store.getJSON('auction:oldslip1');
  assert.ok(o.payment.slipPurged);
  assert.strictEqual(o.payment.receivedAt, old);
});
