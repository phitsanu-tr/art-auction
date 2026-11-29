// Local dev server: serves /public and routes /api/* to the same handlers Vercel uses.
const http = require('http');
const fs = require('fs');
const path = require('path');

const routes = [
  [/^\/api\/me$/, null, './api/me.js'],
  [/^\/api\/auth\/line$/, null, './api/auth/line.js'],
  [/^\/api\/auth\/callback$/, null, './api/auth/callback.js'],
  [/^\/api\/auth\/facebook$/, null, './api/auth/facebook.js'],
  [/^\/api\/auth\/fb-callback$/, null, './api/auth/fb-callback.js'],
  [/^\/api\/auth\/google$/, null, './api/auth/google.js'],
  [/^\/api\/auth\/google-callback$/, null, './api/auth/google-callback.js'],
  [/^\/api\/auth\/email\/start$/, null, './api/auth/email/start.js'],
  [/^\/api\/auth\/email\/verify$/, null, './api/auth/email/verify.js'],
  [/^\/api\/auth\/dev$/, null, './api/auth/dev.js'],
  [/^\/api\/auth\/logout$/, null, './api/auth/logout.js'],
  [/^\/api\/img$/, null, './api/img.js'],
  [/^\/api\/auctions$/, null, './api/auctions/index.js'],
  [/^\/api\/auctions\/([a-f0-9]{8})$/, 'id', './api/auctions/[id]/index.js'],
  [/^\/api\/auctions\/([a-f0-9]{8})\/bid$/, 'id', './api/auctions/[id]/bid.js'],
  [/^\/api\/auctions\/([a-f0-9]{8})\/pay$/, 'id', './api/auctions/[id]/pay.js'],
  [/^\/api\/auctions\/([a-f0-9]{8})\/confirm$/, 'id', './api/auctions/[id]/confirm.js'],
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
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
    let file = p === '/' ? '/index.html' : p;
    if (!path.extname(file)) file += '.html';
    const full = path.join(__dirname, 'public', path.normalize(file));
    if (!full.startsWith(path.join(__dirname, 'public'))) { res.statusCode = 403; return res.end(); }
    fs.readFile(full, (err, buf) => {
      if (err) { res.statusCode = 404; return res.end('Not found'); }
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
