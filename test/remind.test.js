const test = require('node:test');
const assert = require('node:assert');
delete process.env.UPSTASH_REDIS_REST_URL;
const store = require('../lib/store');
const R = require('../lib/reminders');

const mk = (over) => ({ id: ('rm' + Math.random().toString(36).slice(2) + '0000000000').slice(0, 12), title: 'งานทดสอบ', sellerId: 's1', status: 'open', hidden: false, current: 500,
  startPrice: 500, minStep: 50, bids: [{ uid: 'b', name: 'x', amount: 500, at: Date.now() }], endsAt: Date.now() + 5 * 3600e3, createdAt: Date.now() - 1e6, type: 'auction', ...over });
const put = async (a) => { await store.setJSON('auction:' + a.id, a); await store.sadd('auctions', a.id); return a; };

test('toggle on/off, rejects seller and <1h', async () => {
  const a = await put(mk());
  assert.deepStrictEqual(await R.toggle({ id: 'u1' }, a.id), { remind: true });
  assert.ok(await R.has('u1', a.id));
  assert.deepStrictEqual(await R.toggle({ id: 'u1' }, a.id), { remind: false });
  assert.ok(!(await R.has('u1', a.id)));
  await assert.rejects(R.toggle({ id: 's1' }, a.id), /เจ้าของ/);
  const soon = await put(mk({ endsAt: Date.now() + 20 * 60e3 }));
  await assert.rejects(R.toggle({ id: 'u1' }, soon.id), /1 ชั่วโมง/);
});

test('run only fires reminders inside the last hour, once', async () => {
  const a = await put(mk());
  await R.toggle({ id: 'u2' }, a.id);
  assert.strictEqual(await R.run(Date.now()), 0); // 5h left
  assert.ok(await R.has('u2', a.id));
  const later = a.endsAt - 30 * 60e3;
  await store.setJSON('user:u2', { id: 'u2', name: 'U2' });
  assert.strictEqual(await R.run(later), 1);
  assert.ok(!(await R.has('u2', a.id)));
  assert.strictEqual(await R.run(later), 0); // not twice
  const n = await store.getJSON('notif:u2');
  assert.ok(n && n.items.some((i) => i.type === 'closing' && i.path === '/art/' + a.id));
});
