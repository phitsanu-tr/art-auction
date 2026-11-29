const test = require('node:test'), assert = require('node:assert');
const { limitFor, listPlans } = require('../lib/plans');

test('plans: names/prices, launch period unlocks top limit, PLANS_OPEN=0 enforces plan limits', () => {
  assert.deepEqual(listPlans().map((p) => [p.name, p.price]), [['ฟรี', 0], ['Standard', 99], ['Premium', 249]]);
  delete process.env.PLANS_OPEN;
  assert.equal(limitFor({ plan: 'free' }), 30);
  process.env.PLANS_OPEN = '0';
  assert.equal(limitFor({ plan: 'free' }), 2);
  assert.equal(limitFor({ plan: 'standard' }), 10);
  assert.equal(limitFor({ plan: 'premium' }), 30);
  delete process.env.PLANS_OPEN;
});
