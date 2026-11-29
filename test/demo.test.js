const test = require('node:test'), assert = require('node:assert');
process.env.SESSION_SECRET = 'x'.repeat(40);
const store = require('../lib/store');
const { listAuctions, loadAuction } = require('../lib/auctions');
const { validateBid } = require('../lib/rules');

test('demo auctions appear only when DEMO_DATA=1, and can be hidden again', async () => {
  store._resetMemory();
  delete process.env.DEMO_DATA;
  assert.equal((await listAuctions()).length, 0);
  process.env.DEMO_DATA = '1';
  const on = await listAuctions();
  assert.equal(on.length, 12);
  assert.ok(on.every((a) => a.demo));
  assert.ok(on.filter((a) => a.status === 'open').length >= 8);
  assert.ok(on.some((a) => a.status === 'closed'));
  assert.ok(new Set(on.map((a) => a.sellerName)).size >= 5);
  assert.equal((await listAuctions()).length, 12); // second call does not duplicate
  delete process.env.DEMO_DATA;
  assert.equal((await listAuctions()).length, 0);
  await assert.rejects(() => loadAuction('de000001'));
});

test('nobody can bid on a demo auction', async () => {
  store._resetMemory();
  process.env.DEMO_DATA = '1';
  const a = (await listAuctions()).find((x) => x.status === 'open');
  assert.match(validateBid(a, { id: 'u9' }, a.current + 10, Date.now()), /ตัวอย่าง/);
  delete process.env.DEMO_DATA;
});
