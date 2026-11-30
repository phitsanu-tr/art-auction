// Upstash Redis (REST) with an in-memory fallback for local development and tests.
const URL_ = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
// Every key is namespaced so this app can safely share a Redis database with other apps.
const PREFIX = () => (process.env.REDIS_PREFIX === undefined ? 'artauction:' : process.env.REDIS_PREFIX);

const mem = new Map(); // key -> { v, exp }
const sets = new Map(); // key -> Set

function memGet(key) {
  const e = mem.get(key);
  if (!e) return null;
  if (e.exp && e.exp <= Date.now()) { mem.delete(key); return null; }
  return e.v;
}

function memCmd(args) {
  const [op, key, ...rest] = args;
  switch (String(op).toUpperCase()) {
    case 'GET': return memGet(key);
    case 'SET': {
      const val = rest[0];
      const opts = rest.slice(1).map(String);
      const nx = opts.includes('NX');
      const pxI = opts.indexOf('PX');
      if (nx && memGet(key) !== null) return null;
      mem.set(key, { v: val, exp: pxI >= 0 ? Date.now() + Number(opts[pxI + 1]) : 0 });
      return 'OK';
    }
    case 'DEL': return mem.delete(key) ? 1 : 0;
    case 'INCR': {
      const cur = memGet(key);
      const n = (cur ? Number(cur) : 0) + 1;
      const e = mem.get(key);
      mem.set(key, { v: String(n), exp: e ? e.exp : 0 });
      return n;
    }
    case 'DECR': {
      const cur = memGet(key);
      const n = (cur ? Number(cur) : 0) - 1;
      const e = mem.get(key);
      mem.set(key, { v: String(n), exp: e ? e.exp : 0 });
      return n;
    }
    case 'PEXPIRE': { const e = mem.get(key); if (!e) return 0; e.exp = Date.now() + Number(rest[0]); return 1; }
    case 'SADD': {
      if (!sets.has(key)) sets.set(key, new Set());
      sets.get(key).add(rest[0]);
      return 1;
    }
    case 'MGET': return [key, ...rest].map((k) => memGet(k));
    case 'SREM': return (sets.get(key) || new Set()).delete(rest[0]) ? 1 : 0;
    case 'SMEMBERS': return [...(sets.get(key) || [])];
    default: throw new Error('memCmd: unsupported ' + op);
  }
}

async function raw(args) {
  const r = await fetch(URL_(), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const j = await r.json();
  if (j.error) throw new Error('redis: ' + j.error);
  return j.result;
}

// MGET takes several keys in one command, so every one of them needs the prefix, not just the first.
function prefixArgs(args) {
  if (String(args[0]).toUpperCase() === 'MGET') return [args[0], ...args.slice(1).map((k) => PREFIX() + k)];
  return [args[0], PREFIX() + args[1], ...args.slice(2)];
}

async function cmd(args) {
  if (!URL_()) return memCmd(args);
  return raw(prefixArgs(args));
}

async function getJSON(key) {
  const v = await cmd(['GET', key]);
  return v ? JSON.parse(v) : null;
}
const setJSON = (key, obj) => cmd(['SET', key, JSON.stringify(obj)]);
const getRaw = (key) => cmd(['GET', key]);
const setRaw = (key, val) => cmd(['SET', key, val]);
// Many JSON values in one round trip (null for missing keys).
const mgetJSON = async (keys) => (keys.length ? (await cmd(['MGET', ...keys])).map((v) => (v ? JSON.parse(v) : null)) : []);
const sadd = (key, member) => cmd(['SADD', key, member]);
const smembers = (key) => cmd(['SMEMBERS', key]);
const srem = (key, member) => cmd(['SREM', key, member]);
const setRawPx = (key, val, ms) => cmd(['SET', key, val, 'PX', String(ms)]);
const del = (key) => cmd(['DEL', key]);
const incr = async (key) => Number(await cmd(['INCR', key]));
const decr = async (key) => Number(await cmd(['DECR', key]));
// Counts hits in a window; returns the new count. The window starts at the first hit.
async function hit(key, windowMs) {
  const n = await cmd(['INCR', key]);
  if (Number(n) === 1) await cmd(['PEXPIRE', key, String(windowMs)]);
  return Number(n);
}

// Simple lock so two bids on one auction cannot interleave.
// The lock lasts 15 s (a slow Redis call must not let it lapse mid-work) and is released only by its
// owner: if it did lapse and someone else took it, the late release must not delete their lock.
const LOCK_MS = 15000;
const RELEASE_LOCK = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
async function withLock(name, fn) {
  const key = 'lock:' + name;
  const token = Math.random().toString(36).slice(2);
  let got = false;
  for (let i = 0; i < 40; i++) {
    if ((await cmd(['SET', key, token, 'NX', 'PX', String(LOCK_MS)])) === 'OK') { got = true; break; }
    await new Promise((r) => setTimeout(r, 75));
  }
  if (!got) throw new Error('ระบบกำลังยุ่ง ลองใหม่อีกครั้ง');
  try { return await fn(); } finally {
    if (URL_()) await raw(['EVAL', RELEASE_LOCK, '1', PREFIX() + key, token]).catch(() => {});
    else if (memGet(key) === token) mem.delete(key);
  }
}

let epoch = 0; // bumped on reset so in-process caches (like the demo seed flag) know the data is gone
function _resetMemory() { mem.clear(); sets.clear(); epoch++; }

module.exports = { incr, decr, getJSON, setJSON, getRaw, setRaw, setRawPx, del, hit, sadd, smembers, srem, mgetJSON, _epoch: () => epoch, withLock, _resetMemory };
