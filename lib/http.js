function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 4.4e6) throw new Error('ข้อมูลใหญ่เกินไป');
    chunks.push(c);
  }
  const s = Buffer.concat(chunks).toString();
  return s ? JSON.parse(s) : {};
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, { maxAge = 0, httpOnly = true } = {}) {
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const c = `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax; Max-Age=${maxAge}${httpOnly ? '; HttpOnly' : ''}${secure}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}

function redirect(res, url) {
  res.statusCode = 302;
  res.setHeader('Location', url);
  res.end();
}

// Optional: POST every unexpected (5xx) error to ERROR_WEBHOOK_URL (Discord / Slack / LINE Notify bridge...).
// At most one alert per distinct message per minute; never throws.
const lastAlert = new Map();
function alertError(req, e) {
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const msg = String((e && e.message) || e).slice(0, 300);
  const now = Date.now();
  if (now - (lastAlert.get(msg) || 0) < 60e3) return;
  lastAlert.set(msg, now);
  if (lastAlert.size > 50) lastAlert.clear();
  const text = `SiamCraft 5xx: ${req.method} ${String(req.url || '').split('?')[0]}\n${msg}`;
  try { fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, content: text }) }).catch(() => {}); } catch { /* ignore */ }
}

// Wraps a handler so thrown errors become JSON responses.
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    const status = e.status || 500;
    send(res, status, { error: status === 500 ? 'เกิดข้อผิดพลาดในระบบ' : e.message, ...(e.extra || {}) });
    if (status === 500) { console.error(e); alertError(req, e); }
  }
};

const fail = (status, message) => Object.assign(new Error(message), { status });

module.exports = { send, readBody, parseCookies, setCookie, redirect, wrap, fail };
