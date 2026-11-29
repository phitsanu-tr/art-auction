// Shared helpers for every page.
const SITE_NAME = 'ArtShore';
const TAGLINE = 'ศิลป์จากริมฝั่ง';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');

async function api(path, body, method) {
  const opts = body === undefined && !method ? {} : { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) };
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

// The header is drawn at once (nav links are static); only the login area waits for /api/me.
// The last known login state is cached so it paints right away without flicker.
const navRight = (u) => `${u ? `<a class="bell" href="/me#notif" aria-label="แจ้งเตือน"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>${u.unread ? `<b>${u.unread > 9 ? '9+' : u.unread}</b>` : ''}</a><a href="/me">${esc(u.name)}</a><a href="/api/auth/logout">ออกจากระบบ</a>`
  : `<a class="lg" href="/login?next=${encodeURIComponent(location.pathname + location.search)}">เข้าสู่ระบบ</a>`}
  <a class="cta" href="/new">เปิดประมูล</a>`;
async function renderHeader() {
  let cached = null;
  try { cached = JSON.parse(sessionStorage.getItem('as_user') || 'null'); } catch { /* ignore */ }
  document.body.insertAdjacentHTML('afterbegin', `
  <header class="hdr">
    <a class="brand" href="/"><i></i>${esc(SITE_NAME)}<small class="tag">${esc(TAGLINE)}</small></a>
    <nav class="nav">
      <span class="nl"><a href="/">ผลงาน</a><a href="/#artists">ศิลปิน</a><a href="/#how">วิธีประมูล</a><a href="/plans">แพ็กเกจ</a><a href="/#about">เกี่ยวกับเรา</a></span>
      <span class="nr">${navRight(cached)}</span>
    </nav>
  </header>`);
  let me = { user: null };
  try { me = await api('/api/me'); } catch { /* offline */ }
  try { sessionStorage.setItem('as_user', JSON.stringify(me.user ? { name: me.user.name, unread: me.unread || 0 } : null)); } catch { /* ignore */ }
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
    <div><div class="flogo">${esc(SITE_NAME)}</div><p class="muted" style="max-width:320px">${esc(TAGLINE)} ประมูลงานแก้วทะเลจากศิลปินไทย ผู้ชนะโอนเงินตรงถึงศิลปิน</p>
      <a class="btn o" style="display:inline-block;width:auto;padding:0 22px" href="https://www.facebook.com/groups/1811870232826503/" target="_blank" rel="noopener">กลุ่ม Sea Glass Thailand</a></div>
    <div><b>ตลาด</b><a href="/#live">ประมูลที่เปิดอยู่</a><a href="/?closed=1#live">ปิดแล้ว</a><a href="/#categories">หมวดงาน</a></div>
    <div><b>${esc(SITE_NAME)}</b><a href="/#about">เกี่ยวกับเรา</a><a href="/#how">วิธีประมูล</a><a href="/#faq">คำถามที่พบบ่อย</a><a href="/plans">แพ็กเกจผู้ขาย</a></div>
    <div><b>บัญชี</b><a href="/login">เข้าสู่ระบบ</a><a href="/new">เปิดประมูล</a><a href="/me">โปรไฟล์</a></div>
  </div><div class="ftr"><span>© ${esc(SITE_NAME)} · ${esc(TAGLINE)}</span><span>ผู้ชนะโอนเงินตรงถึงศิลปิน ไม่ผ่านเว็บ</span></div></footer>`);
}

function planName(me) { const p = (me.plans || []).find((x) => x.id === me.user.plan); return p ? p.name : me.user.plan; }
