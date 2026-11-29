// Realtime push through Ably's REST API (no SDK). Does nothing unless ABLY_API_KEY is set, so the site keeps working
// with plain polling. Browsers only ever get a short-lived, subscribe-only token.
const crypto = require('crypto');

const parts = () => {
  const key = process.env.ABLY_API_KEY || '';
  const i = key.indexOf(':');
  return i > 0 ? { keyName: key.slice(0, i), secret: key.slice(i + 1), key } : null;
};
const enabled = () => !!parts();
const CAPABILITY = JSON.stringify({ 'auction-*': ['subscribe'], auctions: ['subscribe'] });

// Signed TokenRequest that the Ably client exchanges for a token (valid 1 hour, subscribe only).
function tokenRequest(now = Date.now()) {
  const k = parts();
  if (!k) return null;
  const ttl = 3600000, nonce = crypto.randomBytes(12).toString('hex');
  const text = [k.keyName, ttl, CAPABILITY, '', now, nonce].join('\n') + '\n';
  const mac = crypto.createHmac('sha256', k.secret).update(text).digest('base64');
  return { keyName: k.keyName, ttl, capability: CAPABILITY, timestamp: now, nonce, mac };
}

async function publish(channel, name, data) {
  const k = parts();
  if (!k) return false;
  try {
    const r = await fetch(`https://rest.ably.io/channels/${encodeURIComponent(channel)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(k.key).toString('base64') },
      body: JSON.stringify({ name, data }),
      signal: AbortSignal.timeout(1500),
    });
    return r.ok;
  } catch { return false; } // realtime is a bonus: never fail a bid because of it
}

// Tells everyone watching that this auction changed; clients then re-read it from our own API.
const auctionChanged = (id) => Promise.all([publish('auction-' + id, 'changed', { id }), publish('auctions', 'changed', { id })]);

module.exports = { enabled, tokenRequest, publish, auctionChanged };
