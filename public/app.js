// Shared helpers for every page.
const SITE_NAME = 'SiamCraft';
// Contact channel shown in the footer and in terms/privacy. Fill in once the real address exists.
// Privacy-friendly analytics (no cookies), e.g. Plausible: { src: 'https://plausible.io/js/script.js', domain: 'siamcraft.art' }. Leave src empty to disable.
const ANALYTICS = { src: '', domain: '' };
(function () { if (ANALYTICS.src && !/^\/(account|review|login)/.test(location.pathname)) { const s = document.createElement('script'); s.defer = true; s.src = ANALYTICS.src; if (ANALYTICS.domain) s.dataset.domain = ANALYTICS.domain; document.head.appendChild(s); } })();
const SUPPORT = { email: '', line: '' };
const TAGLINE = 'จากมือศิลปิน ถึงมือคุณ';
// [key, name, group]; keep keys in sync with CATEGORIES in lib/auctions.js
const CATEGORIES = [['painting', 'ภาพวาด', 'งานศิลปะ'], ['drawing', 'ภาพประกอบและวาดเส้น', 'งานศิลปะ'], ['print', 'ภาพถ่ายและภาพพิมพ์', 'งานศิลปะ'], ['clay', 'งานปั้นและเซรามิก', 'งานศิลปะ'], ['craft', 'งานคราฟต์แฮนด์เมด', 'งานศิลปะ'],
  ['animals', 'สัตว์ทะเล', 'แก้วทะเล'], ['jelly', 'แมงกะพรุนและปลาดาว', 'แก้วทะเล'], ['frame', 'กรอบภาพ', 'แก้วทะเล'], ['jewelry', 'เครื่องประดับ', 'แก้วทะเล'], ['other', 'อื่นๆ', 'งานศิลปะ']];
const CAT_NAMES = Object.fromEntries(CATEGORIES.map((c) => [c[0], c[1]]));
function catOptions() {
  return ['งานศิลปะ', 'แก้วทะเล'].map((g) => `<optgroup label="${g}">${CATEGORIES.filter((c) => c[2] === g).map((c) => `<option value="${c[0]}">${c[1]}</option>`).join('')}</optgroup>`).join('');
}
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');
const workUrl = (a) => '/art/' + a.id;
const artistUrl = (s) => (s && s.handle ? '/@' + s.handle : '/artist/' + (s && s.key || s && s.sellerKey || s));
const bahtX = (n) => '฿' + Number(n).toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 });

async function api(path, body, method) {
  const opts = body === undefined && !method ? {} : { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) };
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'เกิดข้อผิดพลาด'), { status: r.status, data: j });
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
// "2 นาทีที่แล้ว", "เมื่อวาน 21:40", "3 วันก่อน" (uses the server-synced clock when the page has one)
function fmtAgo(t) {
  const now = typeof nowMs === 'function' ? nowMs() : Date.now(), d = Math.max(0, now - t), m = Math.floor(d / 60000);
  if (m < 1) return 'เมื่อสักครู่';
  if (m < 60) return m + ' นาทีที่แล้ว';
  if (m < 1440) return Math.floor(m / 60) + ' ชั่วโมงที่แล้ว';
  const day = (x) => { const y = new Date(x); return Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()); };
  const days = Math.round((day(now) - day(t)) / 864e5);
  if (days === 1) return 'เมื่อวาน ' + new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  if (days < 7) return days + ' วันก่อน';
  return new Date(t).toLocaleDateString('th-TH', { dateStyle: 'medium' });
}
const fmtDate = (t) => new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

// The header is drawn at once (nav links are static); only the login area waits for /api/me.
// The last known login state is cached so it paints right away without flicker.
const navRight = (u) => `${u ? `<a class="bell" href="/account/notifications" aria-label="แจ้งเตือน" aria-haspopup="dialog" aria-expanded="false"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>${u.unread ? `<b>${u.unread > 9 ? '9+' : u.unread}</b>` : ''}</a><a href="/account">${esc(u.name)}</a><a class="lo" href="/api/auth/logout">ออกจากระบบ</a>`
  : `<a class="lg" href="/login?next=${encodeURIComponent(location.pathname + location.search)}">เข้าสู่ระบบ</a>`}
  <a class="cta" href="/sell">ลงงานขาย</a>`;
// Bell panel: opens under the bell with the latest notifications; marks them read once shown.
function closeBell() { const p = document.getElementById('bellp'); if (p) p.remove(); const b = document.querySelector('.hdr .bell'); if (b) b.setAttribute('aria-expanded', 'false'); }
async function openBell(bell) {
  const p = document.createElement('div');
  p.id = 'bellp'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'แจ้งเตือน');
  const r = bell.getBoundingClientRect(), w = Math.min(380, window.innerWidth - 16);
  p.style.cssText = `top:${Math.round(window.innerWidth <= 720 ? (document.querySelector('.hdr').getBoundingClientRect().bottom + 12) : r.bottom + 8)}px;width:${w}px;left:${Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(r.right + 24 - w)))}px`;
  p.innerHTML = '<div class="bh"><b>แจ้งเตือน</b></div><div class="bl"><div class="be">กำลังโหลด...</div></div><a class="bf" href="/account/notifications">ดูทั้งหมด</a>';
  document.body.appendChild(p); bell.setAttribute('aria-expanded', 'true');
  p.style.setProperty('--ax', Math.round(r.left + r.width / 2 - p.getBoundingClientRect().left) + 'px');
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 6e4)); return m < 1 ? 'เมื่อสักครู่' : m < 60 ? m + ' นาทีที่แล้ว' : m < 1440 ? Math.round(m / 60) + ' ชม. ที่แล้ว' : fmtDate(t); };
  try {
    const d = await api('/api/notifications');
    p.querySelector('.bl').innerHTML = d.items.length
      ? d.items.slice(0, 8).map((i) => `<a class="bi ${i.read ? '' : 'unread'}" href="${esc(i.path)}"><b>${esc(i.title)}</b><span>${esc(i.body)}</span><time>${ago(i.at)}</time></a>`).join('')
      : '<div class="be">ยังไม่มีการแจ้งเตือน</div>';
    if (d.unread) {
      api('/api/notifications', { action: 'read' }).catch(() => {});
      const bd = bell.querySelector('b'); if (bd) bd.remove();
      try { const c = JSON.parse(sessionStorage.getItem('as_user') || 'null'); if (c) { c.unread = 0; sessionStorage.setItem('as_user', JSON.stringify(c)); } } catch { /* ignore */ }
    }
  } catch { p.querySelector('.bl').innerHTML = '<div class="be">โหลดไม่สำเร็จ</div>'; }
}
if (!window.__bellInit) {
  window.__bellInit = true;
  document.addEventListener('click', (e) => {
    const bell = e.target.closest('.hdr .bell');
    if (bell) { e.preventDefault(); document.getElementById('bellp') ? closeBell() : openBell(bell); return; }
    const p = document.getElementById('bellp');
    if (p && !p.contains(e.target)) closeBell();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBell(); });
  window.addEventListener('resize', closeBell);
}

const mobileAcct = (u) => u ? `<a href="/account">บัญชีของฉัน · ${esc(u.name)}</a><a href="/account/notifications">แจ้งเตือน${u.unread ? ' (' + u.unread + ')' : ''}</a><a href="/api/auth/logout">ออกจากระบบ</a>` : `<a href="/login?next=${encodeURIComponent(location.pathname + location.search)}">เข้าสู่ระบบ</a>`;
async function renderHeader() {
  document.querySelectorAll('header.hdr').forEach((h) => h.remove()); // safe to call twice
  let cached = null;
  try { cached = JSON.parse(sessionStorage.getItem('as_user') || 'null'); } catch { /* ignore */ }
  document.body.insertAdjacentHTML('afterbegin', `
  <header class="hdr">
    <a class="brand" href="/"><i></i>${esc(SITE_NAME)}<small class="tag">${esc(TAGLINE)}</small></a>
    <nav class="nav">
      <span class="nl"><a href="/">ผลงาน</a><a href="/artists">ศิลปิน</a><a href="/how">วิธีประมูล</a><a href="/plans">แพ็กเกจ</a><a href="/about">เกี่ยวกับเรา</a><span class="mo">${mobileAcct(cached)}</span></span>
      <span class="nr">${navRight(cached)}</span>
    </nav>
    <button class="hbtn" type="button" aria-label="เมนู" aria-expanded="false"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  </header>`);
  let me = { user: null };
  try { me = await api('/api/me'); } catch { /* offline */ }
  try { sessionStorage.setItem('as_user', JSON.stringify(me.user ? { name: me.user.name, unread: me.unread || 0 } : null)); } catch { /* ignore */ }
  const hdr = document.querySelector('.hdr'), hb = hdr.querySelector('.hbtn');
  const setMenu = (open) => { hdr.classList.toggle('open', open); hb.setAttribute('aria-expanded', String(open)); };
  hb.onclick = (e) => { e.stopPropagation(); setMenu(!hdr.classList.contains('open')); };
  document.addEventListener('click', (e) => { if (hdr.classList.contains('open') && !e.target.closest('.nl')) setMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  const mo = hdr.querySelector('.mo'); if (mo) mo.innerHTML = mobileAcct(me.user ? { ...me.user, unread: me.unread || 0 } : null);
  const nr = document.querySelector('.hdr .nr');
  if (nr) nr.innerHTML = navRight(me.user ? { ...me.user, unread: me.unread || 0 } : null);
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
  document.body.insertAdjacentHTML('beforeend', `<footer><div class="ft2">
    <div><div class="flogo">${esc(SITE_NAME)}</div><p class="muted" style="max-width:320px">${esc(TAGLINE)} ประมูลและซื้อขายงานศิลปะและงานคราฟต์จากศิลปินไทย ผู้ชนะโอนเงินตรงถึงศิลปิน</p></div>
    <div><b>ตลาด</b><a href="/#live">ประมูลที่เปิดอยู่</a><a href="/?closed=1#live">ปิดแล้ว</a><a href="/artists">ศิลปินทั้งหมด</a></div>
    <div><b>${esc(SITE_NAME)}</b><a href="/about">เกี่ยวกับเรา</a><a href="/how">วิธีประมูล</a><a href="/how#faq">คำถามที่พบบ่อย</a><a href="/plans">แพ็กเกจผู้ขาย</a><a href="/help">ช่วยเหลือ</a><a href="/help#report">แจ้งงานละเมิด</a><a href="/terms">เงื่อนไขการใช้งาน</a><a href="/privacy">ความเป็นส่วนตัว</a></div>
    <div><b>ติดต่อเรา</b>${SUPPORT.email ? `<a href="mailto:${esc(SUPPORT.email)}">${esc(SUPPORT.email)}</a>` : ''}${SUPPORT.line ? `<a href="${esc(SUPPORT.line.startsWith('http') ? SUPPORT.line : 'https://line.me/R/ti/p/' + SUPPORT.line)}" target="_blank" rel="noopener">LINE ${esc(SUPPORT.line.startsWith('http') ? '' : SUPPORT.line)}</a>` : ''}<a href="/help#report">ศูนย์ช่วยเหลือ</a></div>
    <div><b>บัญชี</b><a href="/login">เข้าสู่ระบบ</a><a href="/sell">ลงงานขาย</a><a href="/account">โปรไฟล์</a></div>
  </div><div class="ftr"><span>© ${esc(SITE_NAME)} · ${esc(TAGLINE)}</span><span>ผู้ชนะโอนเงินตรงถึงศิลปิน ไม่ผ่านเว็บ</span></div></footer>`);
  if (SUPPORT.email) document.querySelectorAll('.todo').forEach((el) => { if (el.textContent.includes('[อีเมลติดต่อ]')) el.outerHTML = `<a href="mailto:${esc(SUPPORT.email)}">${esc(SUPPORT.email)}</a>`; });
}

function planName(me) { const p = (me.plans || []).find((x) => x.id === me.user.plan); return p ? p.name : me.user.plan; }


// ---- small effects (no libraries). All of them are skipped for people who prefer reduced motion.
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');
let revealIO = null;
// Fade-up when an element scrolls into view. Elements stay visible if IntersectionObserver is missing.
function fxReveal(root) {
  const els = [...(root || document).querySelectorAll('.rv:not(.in)')];
  if (!els.length) return;
  if (reduceMotion() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
  revealIO = revealIO || new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach((e, i) => { e.style.transitionDelay = Math.min(i % 8, 7) * 40 + 'ms'; revealIO.observe(e); });
}
// Counts a baht amount from one number to another (the price on the auction page).
function fxCount(el, from, to, ms = 650) {
  if (reduceMotion() || from === to) { el.textContent = baht(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = baht(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function fxFlash(el) { if (!el || reduceMotion()) return; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.sec .sech, .catc, .how > div, .box, .faq details, .tw, .band, .feat, .alt .in > *').forEach((e) => e.classList.add('rv'));
  fxReveal();
});

// ---- realtime (Ably). Loads its library only when the server has a key; otherwise callers just keep polling.
// liveWatch('auction-<id>', onChange) -> resolves true when connected. onChange runs on every "changed" message.
async function liveWatch(channel, onChange) {
  try {
    const st = await fetch('/api/realtime').then((r) => r.json());
    if (!st.enabled) return false;
    if (!window.Ably) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.ably.com/lib/ably.min-2.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
    const rt = new Ably.Realtime({ authUrl: '/api/realtime?token=1' });
    rt.channels.get(channel).subscribe('changed', () => onChange());
    const live = () => rt.connection.state === 'connected';
    await new Promise((ok) => { if (live()) ok(); else { rt.connection.once('connected', ok); setTimeout(ok, 5000); } });
    liveWatch.live = live;
    return live();
  } catch { return false; }
}

// ---- photo viewer window: openLightbox(urls, startIndex, info, label). info() = side panel data (optional); label = alt text. Swipe / arrows to change, pinch / wheel / double-tap to zoom.
function openLightbox(urls, start = 0, info, label = '') {
  if (!urls || !urls.length) return;
  let i = start, s = 1, tx = 0, ty = 0;
  const side = typeof info === 'function';
  const root = document.createElement('div'); root.className = 'lbx'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'ดูรูปเต็มจอ');
  root.innerHTML = '<div class="lbm' + (side ? ' has-side' : '') + '"><div class="lst"><div class="lc"></div><img class="li" alt="" draggable="false">' +
    (urls.length > 1 ? '<button class="lp" aria-label="รูปก่อนหน้า">‹</button><button class="ln" aria-label="รูปถัดไป">›</button>' : '') + '</div>' +
    (side ? '<aside class="lside"></aside>' : '') + '<button class="lx" aria-label="ปิด">✕</button></div>';
  document.body.appendChild(root); document.body.classList.add('lbx-open');
  const prevFocus = document.activeElement;
  const img = root.querySelector('.li'), cnt = root.querySelector('.lc'), panel = root.querySelector('.lside');
  const apply = () => { img.style.transform = `translate(${tx}px,${ty}px) scale(${s})`; root.classList.toggle('zoomed', s > 1); };
  const reset = () => { s = 1; tx = ty = 0; apply(); };
  const show = (n) => { i = (n + urls.length) % urls.length; img.src = urls[i]; img.alt = label ? label + ' · ภาพที่ ' + (i + 1) : ''; cnt.textContent = urls.length > 1 ? (i + 1) + ' / ' + urls.length : ''; reset();
    root.querySelectorAll('.lth i').forEach((t, k) => t.classList.toggle('on', k === i)); };
  let timer = 0;
  const close = () => { clearInterval(timer); document.removeEventListener('keydown', key); root.remove(); document.body.classList.remove('lbx-open'); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {} };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') show(i - 1); else if (e.key === 'ArrowRight') show(i + 1); };
  document.addEventListener('keydown', key);
  root.querySelector('.lx').onclick = close;
  if (side) {
    const draw = () => {
      const d = info() || {};
      const th = urls.length > 1 ? '<div class="lth">' + urls.map((u, k) => `<i data-k="${k}" role="button" aria-label="รูปที่ ${k + 1}" style="background-image:url('${String(u).replace(/'/g, '%27')}')" class="${k === i ? 'on' : ''}"></i>`).join('') + '</div>' : '';
      panel.innerHTML = (d.badge ? `<div class="lbadge${d.closed ? ' c' : ''}">${esc(d.badge)}</div>` : '') + `<h2>${esc(d.title || '')}</h2>` + (d.by ? `<div class="lby">โดย ${esc(d.by)}</div>` : '') +
        (d.price ? `<div class="lpl">${esc(d.priceLabel || '')}</div><div class="lpr">${esc(d.price)}</div>` : '') + (d.time ? `<div class="ltm">${esc(d.timeLabel || 'เหลือเวลา')} <b>${esc(d.time)}</b></div>` : '') +
        `<div class="lfoot">${th}${d.cta ? `<button class="lcta">${esc(d.cta)}</button>` : ''}</div>`;
      const c = panel.querySelector('.lcta'); if (c) c.onclick = () => { close(); if (d.onCta) d.onCta(); };
    };
    draw(); timer = setInterval(draw, 1000);
    panel.addEventListener('click', (e) => { const t = e.target.closest('.lth i'); if (t) show(Number(t.dataset.k)); });
  }
  const pv = root.querySelector('.lp'), nx = root.querySelector('.ln'); if (pv) { pv.onclick = () => show(i - 1); nx.onclick = () => show(i + 1); }
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  const clamp = () => { const m = (s - 1) * Math.max(img.clientWidth, img.clientHeight) / 2; tx = Math.max(-m, Math.min(m, tx)); ty = Math.max(-m, Math.min(m, ty)); if (s === 1) tx = ty = 0; };
  root.querySelector('.lst').addEventListener('wheel', (e) => { e.preventDefault(); s = Math.max(1, Math.min(5, s * (e.deltaY < 0 ? 1.2 : 1 / 1.2))); clamp(); apply(); }, { passive: false });
  const ptrs = new Map(); let d0 = 0, s0 = 1, sx = 0, lastTap = 0, moved = 0;
  img.addEventListener('pointerdown', (e) => { img.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); sx = e.clientX; moved = 0;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); s0 = s; } });
  img.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return; const p = ptrs.get(e.pointerId); const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; s = Math.max(1, Math.min(5, s0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / (d0 || 1))); }
    else if (s > 1) { tx += dx; ty += dy; }
    clamp(); apply(); });
  const up = (e) => { const wasOne = ptrs.size === 1; ptrs.delete(e.pointerId);
    if (wasOne && s === 1 && urls.length > 1 && Math.abs(e.clientX - sx) > 60) show(i + (e.clientX < sx ? 1 : -1));
    else if (wasOne && moved < 8) { const t = Date.now(); if (t - lastTap < 300) { s = s > 1 ? 1 : 2.5; clamp(); apply(); lastTap = 0; } else lastTap = t; } };
  img.addEventListener('pointerup', up); img.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
  show(i); root.querySelector('.lx').focus();
}
