const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const rt = require('../lib/realtime');

test('disabled without a key: no token, publish is a no-op', async () => {
  delete process.env.ABLY_API_KEY;
  assert.equal(rt.enabled(), false);
  assert.equal(rt.tokenRequest(), null);
  assert.equal(await rt.publish('auction-x', 'changed', {}), false);
});

test('token request is signed with the key secret and subscribe-only', () => {
  process.env.ABLY_API_KEY = 'app.k1:s3cret';
  const t = rt.tokenRequest(1700000000000);
  assert.equal(t.keyName, 'app.k1');
  assert.deepEqual(JSON.parse(t.capability), { 'auction-*': ['subscribe'], auctions: ['subscribe'] });
  const text = [t.keyName, t.ttl, t.capability, '', t.timestamp, t.nonce].join('\n') + '\n';
  assert.equal(t.mac, crypto.createHmac('sha256', 's3cret').update(text).digest('base64'));
  assert.ok(!JSON.stringify(t).includes('s3cret'));
  delete process.env.ABLY_API_KEY;
});

test('auctionChanged publishes to the auction channel and the list channel; failures never throw', async () => {
  process.env.ABLY_API_KEY = 'app.k1:s3cret';
  const real = global.fetch, urls = [];
  global.fetch = async (u, o) => { urls.push([String(u), o.headers.Authorization]); return { ok: true }; };
  await rt.auctionChanged('abcd1234');
  assert.ok(urls.some(([u]) => u.endsWith('/channels/auction-abcd1234/messages')));
  assert.ok(urls.some(([u]) => u.endsWith('/channels/auctions/messages')));
  assert.equal(urls[0][1], 'Basic ' + Buffer.from('app.k1:s3cret').toString('base64'));
  global.fetch = async () => { throw new Error('down'); };
  assert.deepEqual(await rt.auctionChanged('abcd1234'), [false, false]);
  global.fetch = real; delete process.env.ABLY_API_KEY;
});
