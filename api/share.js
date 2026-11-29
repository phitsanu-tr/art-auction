// Link-preview page for /a/<id>: Facebook/LINE crawlers read the Open Graph tags, people are sent on to the auction.
const { loadAuction } = require('../lib/auctions');
const { toView } = require('../lib/view');
const social = require('../lib/social');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = async (req, res) => {
  const base = process.env.BASE_URL || `https://${req.headers.host}`;
  const sk = String(new URL(req.url, 'http://x').searchParams.get('s') || '').replace(/[^a-f0-9]/g, '').slice(0, 10);
  const id = String(new URL(req.url, 'http://x').searchParams.get('id') || '').replace(/[^a-f0-9]/g, '').slice(0, 8);
  let title = 'SiamCraft · จากมือศิลปิน ถึงมือคุณ', desc = 'ประมูลและซื้อขายงานศิลปะและงานคราฟต์จากศิลปินไทย', image = '';
  try {
    const a = toView(await loadAuction(id, Date.now()), Date.now(), null);
    title = `${a.title} · SiamCraft`;
    desc = `ราคาปัจจุบัน ${a.current.toLocaleString('en-US')} บาท · โดย ${a.sellerName}` + (a.status === 'open' ? ' · เข้ามาบิทได้เลย' : ' · ปิดประมูลแล้ว');
    image = /^https?:/.test(a.images[0] || '') ? a.images[0] : base + (a.images[0] || '');
  } catch { /* unknown id: fall back to the site-wide preview */ }
  let path = id ? `/auction?id=${id}` : '/', canon = '/a/' + id;
  if (sk) {
    path = `/artist?k=${sk}`; canon = '/s/' + sk;
    try {
      const d = await social.artistPage(sk, null, Date.now());
      title = `${d.name} · SiamCraft`;
      desc = (d.verified ? 'ศิลปินยืนยันแล้ว · ' : '') + `ผลงาน ${d.auctions.length} ชิ้น · ผู้ติดตาม ${d.followers || 0}` + (d.bio ? ' · ' + String(d.bio).slice(0, 80) : '');
      const im = (d.auctions[0] || {}).images; image = im && im[0] ? (/^https?:/.test(im[0]) ? im[0] : base + im[0]) : image;
    } catch { /* unknown artist: site-wide preview */ }
  }
  const target = base + path;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  res.end(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta property="og:site_name" content="SiamCraft"><meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(base + canon)}">${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : ''}
<meta http-equiv="refresh" content="0;url=${esc(target)}"></head><body><a href="${esc(target)}">${esc(title)}</a><script>location.replace(${JSON.stringify(target)})</script></body></html>`);
};
