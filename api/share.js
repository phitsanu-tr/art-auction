// Pages whose link preview matters: /art/<id>, /artist/<key>, /@<handle>. The static page is served with
// Open Graph tags injected, so Facebook/LINE crawlers get a preview and people get the normal page at the same URL.
const fs = require('fs');
const path = require('path');
const { loadAuction } = require('../lib/auctions');
const { toView } = require('../lib/view');
const social = require('../lib/social');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const readPage = (name) => fs.readFileSync(path.join(process.cwd(), 'public', name + '.html'), 'utf8');

module.exports = async (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const base = process.env.BASE_URL || `https://${req.headers.host}`;
  const id = (/^(?:[0-9a-z]{12}|[a-f0-9]{8})/.exec(String(q.get('slug') || q.get('id') || '')) || [''])[0];
  const key = String(q.get('k') || '').replace(/[^a-f0-9]/g, '').slice(0, 10);
  const handle = String(q.get('h') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  const staticName = ['index', 'how', 'about', 'artists'].includes(q.get('page')) ? q.get('page') : '';
  if (staticName) { // plain pages: only add a share picture + canonical so link previews have an image
    let html;
    try { html = readPage(staticName); } catch { res.statusCode = 302; res.setHeader('Location', '/'); return res.end(); }
    const t = (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || 'SiamCraft';
    const canon = base + (staticName === 'index' ? '/' : '/' + staticName);
    const hasOg = html.includes('og:title');
    const meta = `${hasOg ? '' : `<meta property="og:title" content="${esc(t)}"><meta property="og:type" content="website"><meta property="og:site_name" content="SiamCraft">`}
<meta property="og:url" content="${esc(canon)}"><meta property="og:image" content="${esc(base + '/og.png')}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`;
    res.statusCode = 200; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    return res.end(html.replace('</head>', meta + '\n</head>'));
  }
  const page = key || handle ? 'artist' : id ? 'auction' : '';
  if (!page) { res.statusCode = 302; res.setHeader('Location', '/'); return res.end(); }

  let title = 'SiamCraft · จากมือศิลปิน ถึงมือคุณ', desc = 'ประมูลและซื้อขายงานศิลปะและงานคราฟต์จากศิลปินไทย', image = '', canon = base + '/';
  let ld = null; // schema.org block: what Google reads for a rich result, never shown on the page
  try {
    if (page === 'auction') {
      const a = toView(await loadAuction(id, Date.now()), Date.now(), null);
      if (a.hidden) throw new Error('hidden');
      title = `${a.title} · SiamCraft`;
      desc = `ราคาปัจจุบัน ${a.current.toLocaleString('en-US')} บาท · โดย ${a.sellerName}` + (a.status === 'open' ? ' · เปิดอยู่' : ' · ปิดแล้ว');
      image = /^https?:/.test(a.images[0] || '') ? a.images[0] : base + (a.images[0] || '');
      canon = base + '/art/' + id;
      const rev = a.demo ? null : await require('../lib/store').getJSON('reviews:' + a.sellerId);
      ld = {
        '@context': 'https://schema.org', '@type': 'Product', name: a.title, sku: a.id,
        description: String(a.desc || '').slice(0, 300), category: a.category,
        image: image ? [image] : [], url: canon,
        offers: {
          '@type': 'Offer', price: String(a.current), priceCurrency: 'THB', url: canon,
          availability: a.status === 'open' ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
          priceValidUntil: new Date(a.endsAt).toISOString(),
          seller: { '@type': 'Person', name: a.sellerName },
        },
      };
      if (rev && rev.n) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: String(Math.round((rev.sum / rev.n) * 10) / 10), reviewCount: String(rev.n) };
    } else {
      const k = key || await social.keyForHandle(handle);
      const d = await social.artistPage(k, null, Date.now());
      title = `${d.name} · SiamCraft`;
      desc = (d.verified ? 'ศิลปินยืนยันแล้ว · ' : '') + `ผลงาน ${d.auctions.length} ชิ้น · ผู้ติดตาม ${d.followers || 0}` + (d.bio ? ' · ' + String(d.bio).slice(0, 80) : '');
      const im = (d.auctions[0] || {}).images;
      image = im && im[0] ? (/^https?:/.test(im[0]) ? im[0] : base + im[0]) : '';
      canon = base + (d.handle ? '/@' + d.handle : '/artist/' + k);
      ld = { '@context': 'https://schema.org', '@type': 'Person', name: d.name, url: canon, description: String(d.bio || '').slice(0, 300), image: image || undefined };
    }
  } catch { /* unknown or hidden: generic preview, the page itself shows the not-found message */ }

  const meta = `<meta property="og:site_name" content="SiamCraft"><meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canon)}">${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : ''}
<meta name="description" content="${esc(desc)}">`;
  let html;
  try { html = readPage(page); } catch { res.statusCode = 302; res.setHeader('Location', '/'); return res.end(); }
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  const ldTag = ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : '';
  html = html.replace('</head>', ldTag + '\n' + meta + '\n</head>');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  res.end(html);
};
