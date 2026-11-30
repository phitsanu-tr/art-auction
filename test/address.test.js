const test = require('node:test');
const assert = require('node:assert');
delete process.env.UPSTASH_REDIS_REST_URL;
const store = require('../lib/store');
const address = require('../lib/address');
const orders = require('../lib/orders');

const id = () => ('ad' + Math.random().toString(36).slice(2) + '0000000000').slice(0, 12);
const good = { name: 'คุณผู้ชนะ ใจดี', phone: '081-234-5678', line: '99/9 ซ.สุขุมวิท 21 แขวงคลองเตยเหนือ เขตวัฒนา', province: 'กรุงเทพมหานคร', zip: '10110' };
const mkOrder = async (status = 'reported') => {
  const a = { id: id(), title: 'ปูทอง', sellerId: 's1', winnerId: 'w1', status: 'closed', current: 500, payment: { status, deadline: Date.now() + 1e6, addrRequired: true } };
  await store.setJSON('auction:' + a.id, a); await store.setJSON('user:w1', { id: 'w1', name: 'W' }); await store.setJSON('user:s1', { id: 's1', name: 'S' });
  return a;
};

test('validation', () => {
  assert.deepStrictEqual(address.clean(good).phone, '0812345678');
  for (const bad of [{ name: '' }, { phone: '12345' }, { line: 'สั้น' }, { province: '' }, { zip: '1011' }]) assert.throws(() => address.clean({ ...good, ...bad }));
});

test('buyer saves after reporting, seller sees it only after confirming', async () => {
  const a = await mkOrder('reported');
  await assert.rejects(address.save({ id: 's1' }, a.id, good), /เฉพาะผู้ซื้อ/);
  await address.save({ id: 'w1' }, a.id, { ...good, remember: true });
  assert.ok((await store.getJSON('auction:' + a.id)).payment.addressAt);
  assert.strictEqual((await address.read({ id: 's1' }, a.id)).address, null); // not confirmed yet
  assert.strictEqual((await address.read({ id: 'w1' }, a.id)).address.zip, '10110');
  assert.strictEqual((await address.read({ id: 'nobody' }, a.id)).address, null);
  const c = await store.getJSON('auction:' + a.id); c.payment.status = 'confirmed'; await store.setJSON('auction:' + a.id, c);
  assert.strictEqual((await address.read({ id: 's1' }, a.id)).address.name, 'คุณผู้ชนะ ใจดี');
  assert.strictEqual((await store.getJSON('user:w1')).savedAddress.zip, '10110');
});

test('cannot save before paying or after shipping', async () => {
  const a = await mkOrder('awaiting');
  await assert.rejects(address.save({ id: 'w1' }, a.id, good), /หลังแจ้งโอน/);
  const b = await mkOrder('confirmed'); const c = await store.getJSON('auction:' + b.id); c.payment.shippedAt = Date.now(); await store.setJSON('auction:' + b.id, c);
  await assert.rejects(address.save({ id: 'w1' }, b.id, good), /ส่งของแล้ว/);
});

test('seller nudge: only when confirmed and no address, once per 12h; works via orders.act', async () => {
  const a = await mkOrder('reported');
  await assert.rejects(orders.act({ id: 's1' }, a.id, { action: 'nudge' }), /ยืนยันรับเงิน/);
  const c = await store.getJSON('auction:' + a.id); c.payment.status = 'confirmed'; await store.setJSON('auction:' + a.id, c);
  await assert.rejects(orders.act({ id: 'w1' }, a.id, { action: 'nudge' }), /เฉพาะผู้ขาย/);
  assert.deepStrictEqual(await orders.act({ id: 's1' }, a.id, { action: 'nudge' }), { ok: true });
  await assert.rejects(orders.act({ id: 's1' }, a.id, { action: 'nudge' }), /ลองใหม่/);
  await orders.act({ id: 'w1' }, a.id, { action: 'address', ...good });
  const d = await mkOrder('confirmed'); await orders.act({ id: 'w1' }, d.id, { action: 'address', ...good });
  await assert.rejects(orders.act({ id: 's1' }, d.id, { action: 'nudge' }), /กรอกที่อยู่แล้ว/);
});

test('purge deletes the address after retention, keeps it during a dispute', async () => {
  const a = await mkOrder('confirmed'); await address.save({ id: 'w1' }, a.id, good);
  const c = await store.getJSON('auction:' + a.id); c.payment.receivedAt = Date.now() - 100 * 864e5; await store.setJSON('auction:' + a.id, c);
  assert.strictEqual(await address.purge([{ ...c, dispute: { status: 'open' } }]), 0);
  assert.strictEqual(await address.purge([c]), 1);
  assert.strictEqual(await store.getJSON('addr:' + a.id), null);
  assert.strictEqual((await address.read({ id: 'w1' }, a.id)).address, null);
});

test('sender details are private, validated and clearable', async () => {
  const address = require('../lib/address');
  const u = { id: 'sndr-' + Date.now() };
  assert.deepEqual(await address.senderGet(u), { name: '', phone: '', line: '' });
  await assert.rejects(address.senderSave(u, { phone: '123' }));
  const v = await address.senderSave(u, { name: ' ร้านทดสอบ ', phone: '089-123-4567', line: '1/2 ถ.ทดสอบ' });
  assert.equal(v.phone, '0891234567');
  assert.equal((await address.senderGet(u)).name, 'ร้านทดสอบ');
  await address.senderSave(u, {});
  assert.equal((await address.senderGet(u)).phone, '');
});
