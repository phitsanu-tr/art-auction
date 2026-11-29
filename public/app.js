// Shared helpers for every page.
const SITE_NAME = 'ArtShore';
const TAGLINE = 'ศิลป์จากริมฝั่ง';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');

async function api(path, body) {
  const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'เกิดข้อผิดพลาด'), { status: r.status });
  return j;
}

// Server clock offset so countdowns follow the server, not the visitor's clock.
let clockOffset = 0;
const syncClock = (serverNow) => { clockOffset = serverNow - Date.now(); };
const nowMs = () => Date.now() + clockOffset;

function fmtLeft(ms) {
  if (ms <= 0) return 'ปิดแล้ว';
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return (d ? d + ' วัน ' : '') + `${hh}:${mm}:${ss}`;
}
const fmtDate = (t) => new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

async function renderHeader() {
  let me = { user: null };
  try { me = await api('/api/me'); } catch { /* offline */ }
  const u = me.user;
  document.body.insertAdjacentHTML('afterbegin', `
  <header class="hdr">
    <a class="brand" href="/"><i></i>${esc(SITE_NAME)}<small class="tag">${esc(TAGLINE)}</small></a>
    <nav class="nav">
      <a href="/">ประมูลที่เปิดอยู่</a>
      <a class="cta" href="/new">เปิดประมูล</a>
      ${u ? `<a href="/me">${esc(u.name)}</a><a href="/api/auth/logout">ออกจากระบบ</a>`
          : `<a href="/login?next=${encodeURIComponent(location.pathname + location.search)}">เข้าสู่ระบบ</a>`}
    </nav>
  </header>`);
  return me;
}

// Resize a photo in the browser so uploads stay small.
function resizeToJpeg(file, maxDim = 1000, limit = 450000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.82, out = c.toDataURL('image/jpeg', q);
      while (out.length > limit && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      out.length > limit ? reject(new Error('รูปใหญ่เกินไป ลองรูปอื่น')) : resolve(out);
    };
    img.onerror = () => reject(new Error('เปิดรูปไม่ได้'));
    img.src = url;
  });
}

function showMsg(el, text, kind = 'err') {
  el.className = kind;
  el.textContent = text;
  el.hidden = !text;
}

function renderFooter() {
  document.body.insertAdjacentHTML('beforeend', `<footer class="ftr"><span>© ${esc(SITE_NAME)} · ${esc(TAGLINE)}</span><span>ผู้ชนะโอนเงินตรงถึงศิลปิน ไม่ผ่านเว็บ</span></footer>`);
}
