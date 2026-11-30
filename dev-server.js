// Local dev server: serves /public and routes /api/* to the same handlers Vercel uses.
const http = require('http');
const fs = require('fs');
const path = require('path');

const routes = [
  [/^\/api\/me$/, null, './api/me.js'],
  [/^\/api\/hub$/, null, './api/hub.js'],
  [/^\/api\/realtime$/, null, './api/realtime.js'],
  [/^\/api\/notifications$/, null, './api/notifications.js'],
  [/^\/api\/auth\/[a-z\/-]+$/, null, './api/auth/[...path].js'],
  [/^\/api\/share$/, null, './api/share.js'],
  [/^\/api\/img$/, null, './api/img.js'],
  [/^\/api\/auctions$/, null, './api/auctions/index.js'],
  [/^\/api\/auctions\/((?:[0-9a-z]{12}|[a-f0-9]{8}))$/, 'id', './api/auctions/[id]/index.js'],
  [/^\/api\/auctions\/((?:[0-9a-z]{12}|[a-f0-9]{8}))\/bid$/, 'id', './api/auctions/[id]/bid.js'],
  [/^\/api\/auctions\/((?:[0-9a-z]{12}|[a-f0-9]{8}))\/pay$/, 'id', './api/auctions/[id]/pay.js'],
  [/^\/api\/auctions\/((?:[0-9a-z]{12}|[a-f0-9]{8}))\/confirm$/, 'id', './api/auctions/[id]/confirm.js'],
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/sitemap.xml') { req.query = { op: 'sitemap' }; return require('./api/hub')(req, res); }
    if (p.startsWith('/api/')) {
      for (const [re, key, file] of routes) {
        const m = re.exec(p);
        if (!m) continue;
        req.query = Object.fromEntries(url.searchParams);
        if (key) req.query[key] = m[1];
        return require(file)(req, res);
      }
      res.statusCode = 404;
      return res.end('{"error":"not found"}');
    }
    if (/^\/art\/(?:[0-9a-z]{12}|[a-f0-9]{8})\/edit$/.test(p)) { res.setHeader('Content-Type', MIME['.html']); return fs.createReadStream(path.join(__dirname, 'public', 'edit.html')).pipe(res); }
    if (/^\/account\/[a-z]+$/.test(p)) { res.setHeader('Content-Type', MIME['.html']); return fs.createReadStream(path.join(__dirname, 'public', 'account.html')).pipe(res); }
    const pretty = /^\/art\/([^/]+)$/.exec(p) || /^\/artist\/([a-f0-9]+)$/.exec(p) || /^\/@([^/]+)$/.exec(p);
    if (pretty) {
      req.query = p.startsWith('/art/') ? { slug: decodeURIComponent(pretty[1]) } : p.startsWith('/artist/') ? { k: pretty[1] } : { h: decodeURIComponent(pretty[1]) };
      req.url = '/api/share?' + new URLSearchParams(req.query);
      return require('./api/share.js')(req, res);
    }
    const st = { '/': 'index', '/how': 'how', '/about': 'about', '/artists': 'artists' }[p];
    if (st) { req.url = '/api/share?page=' + st; return require('./api/share.js')(req, res); }
    let file = p === '/' ? '/index.html' : p;
    if (!path.extname(file)) file += '.html';
    const full = path.join(__dirname, 'public', path.normalize(file));
    if (!full.startsWith(path.join(__dirname, 'public'))) { res.statusCode = 403; return res.end(); }
    fs.readFile(full, (err, buf) => {
      if (err) { res.statusCode = 404; res.setHeader('Content-Type', MIME['.html']); return fs.createReadStream(path.join(__dirname, 'public', '404.html')).pipe(res); }
      res.setHeader('Content-Type', MIME[path.extname(full)] || 'application/octet-stream');
      res.end(buf);
    });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createServer().listen(port, () => console.log('http://localhost:' + port));
}
