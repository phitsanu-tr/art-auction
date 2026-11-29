const test = require('node:test');
const assert = require('node:assert');
const jpeg = require('jpeg-js');
const { createServer } = require('../dev-server');

let server, base;
test.before(async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
  process.env.PLANS_OPEN = '0'; process.env.FREE_AUCTIONS_PER_MONTH = '20';
  process.env.SELLER_APPROVAL = '1'; process.env.ADMIN_IDS = 'dev:comAdmin';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); delete process.env.SELLER_APPROVAL; delete process.env.ADMIN_IDS; });

const login = async (name) => (await fetch(`${base}/api/auth/dev?name=${encodeURIComponent(name)}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (cookie, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
// a real (small) JPEG; each seed is its own random blocky picture, so two seeds are two different pictures
const pic = (seed) => {
  let t = (seed * 2654435761) >>> 0;
  const rnd = () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const cells = Array.from({ length: 8 }, () => Array.from({ length: 9 }, () => Math.floor(rnd() * 256)));
  const w = 72, h = 64, d = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = cells[Math.floor(y / 8)][Math.floor(x / 8)];
    const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  return 'data:image/jpeg;base64,' + jpeg.encode({ data: d, width: w, height: h }, 90).data.toString('base64');
};
let uniq = 5000;
const apply = (c, extra = {}) => call(c, 'POST', '/api/hub', { op: 'apply', legalName: 'ใบเตย ทดสอบ', links: { instagram: '@boytey.test' }, proof: [pic(1)], ...extra });
const setup = (c) => call(c, 'POST', '/api/me', { sellerName: 'ร้านทดสอบ', promptpay: '0812345678' });
const mk = (c, body = {}) => call(c, 'POST', '/api/auctions', { title: 'งานทดสอบ', startPrice: 100, endsAt: Date.now() + 3_600_000, images: [pic(uniq++)], ...body });

test('new sellers cannot list until an admin approves; admin sees queue with proof', async () => {
  const admin = await login('comAdmin'), s = await login('comSeller1');
  await setup(s);
  const blocked = await mk(s);
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual((await call(s, 'GET', '/api/me')).json.user.seller.status, 'none');

  assert.strictEqual((await apply(s, { links: {} })).status, 400, 'needs a social link');
  assert.strictEqual((await apply(s, { proof: [] })).status, 400, 'needs proof');
  assert.strictEqual((await apply(s, { links: { facebook: 'javascript:alert(1)' } })).status, 400);
  const ok = await apply(s);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.user.seller.status, 'pending');
  assert.strictEqual((await mk(s)).status, 403, 'still blocked while pending');

  assert.strictEqual((await call(s, 'GET', '/api/hub?op=admin')).status, 403, 'non-admin cannot open queue');
  const q = await call(admin, 'GET', '/api/hub?op=admin');
  const me = q.json.applicants.find((a) => a.legalName === 'ใบเตย ทดสอบ');
  assert.ok(me && me.proofCount === 1 && me.links.instagram.label === '@boytey.test');
  const proof = await fetch(`${base}/api/hub?op=proof&uid=${encodeURIComponent(me.uid)}&n=0`, { headers: { Cookie: admin } });
  assert.strictEqual(proof.status, 200); assert.match(proof.headers.get('content-type'), /image\/jpeg/);
  assert.strictEqual((await fetch(`${base}/api/hub?op=proof&uid=${encodeURIComponent(me.uid)}&n=0`, { headers: { Cookie: s } })).status, 403);

  assert.strictEqual((await call(s, 'POST', '/api/hub', { op: 'decide', uid: me.uid, decision: 'approve' })).status, 403);
  assert.strictEqual((await call(admin, 'POST', '/api/hub', { op: 'decide', uid: me.uid, decision: 'approve' })).status, 200);
  const user = (await call(s, 'GET', '/api/me')).json.user;
  assert.strictEqual(user.seller.status, 'approved'); assert.strictEqual(user.seller.canSell, true);
  assert.strictEqual((await mk(s)).status, 201);
  const notes = (await call(s, 'GET', '/api/notifications')).json;
  assert.ok(JSON.stringify(notes).includes('ยืนยันแล้ว'), 'applicant is told');
});

test('rejected applicants stay blocked and can reapply after "more info"', async () => {
  const admin = await login('comAdmin'), s = await login('comSeller2');
  await setup(s); await apply(s, { proof: [pic(3)] });
  const uid = 'dev:comSeller2';
  await call(admin, 'POST', '/api/hub', { op: 'decide', uid, decision: 'more', note: 'ขอรูประหว่างทำเพิ่ม' });
  const st = (await call(s, 'GET', '/api/me')).json.user.seller;
  assert.strictEqual(st.status, 'more'); assert.strictEqual(st.note, 'ขอรูประหว่างทำเพิ่ม');
  assert.strictEqual((await mk(s)).status, 403);
  assert.strictEqual((await apply(s, { proof: [pic(3), pic(4)] })).json.user.seller.status, 'pending', 'resubmitting puts it back in the queue');
  await call(admin, 'POST', '/api/hub', { op: 'decide', uid, decision: 'reject', note: 'ไม่ผ่าน' });
  assert.strictEqual((await mk(s)).status, 403);
});

test('a photo another account already uploaded is refused; the same account may reuse its own', async () => {
  const admin = await login('comAdmin'), a = await login('comSellerA'), b = await login('comSellerB');
  for (const [c, n] of [[a, 'comSellerA'], [b, 'comSellerB']]) { await setup(c); await apply(c, { proof: [pic(10 + n.length)] }); await call(admin, 'POST', '/api/hub', { op: 'decide', uid: 'dev:' + n, decision: 'approve' }); }
  const photo = pic(77);
  assert.strictEqual((await mk(a, { images: [photo] })).status, 201);
  const dup = await mk(b, { images: [photo] });
  assert.strictEqual(dup.status, 409); assert.match(dup.json.error, /บัญชีอื่น/);
  assert.strictEqual((await mk(a, { images: [photo] })).status, 201, 'own photo again is fine');
  assert.strictEqual((await mk(b, { images: [pic(uniq++)] })).status, 201, 'a different picture is fine');
});

test('profile links, follow, like, comments', async () => {
  const admin = await login('comAdmin'), s = await login('comSeller3'), f = await login('comFan');
  await setup(s); await apply(s, { proof: [pic(30)] }); await call(admin, 'POST', '/api/hub', { op: 'decide', uid: 'dev:comSeller3', decision: 'approve' });
  const p = await call(s, 'POST', '/api/hub', { op: 'profile', bio: 'ทำจี้แก้วทะเล', place: 'หัวหิน', links: { facebook: 'https://facebook.com/boy.glass', tiktok: '@boy.craft' } });
  assert.strictEqual(p.json.user.profile.links.tiktok.url, 'https://www.tiktok.com/@boy.craft');
  const id = (await mk(s)).json.id;
  const key = p.json.user.key;

  let art = (await call(f, 'GET', '/api/hub?op=artist&k=' + key)).json;
  assert.strictEqual(art.verified, true); assert.strictEqual(art.bio, 'ทำจี้แก้วทะเล'); assert.strictEqual(art.followers, 0); assert.strictEqual(art.auctions.length, 1);
  assert.strictEqual((await call(null, 'POST', '/api/hub', { op: 'follow', k: key })).status, 401);
  assert.strictEqual((await call(s, 'POST', '/api/hub', { op: 'follow', k: key })).status, 400, 'cannot follow yourself');
  assert.deepStrictEqual((await call(f, 'POST', '/api/hub', { op: 'follow', k: key })).json, { following: true, followers: 1 });
  assert.strictEqual((await call(f, 'GET', '/api/hub?op=artist&k=' + key)).json.following, true);
  assert.strictEqual((await call(f, 'POST', '/api/hub', { op: 'follow', k: key })).json.following, false);

  assert.strictEqual((await call(f, 'POST', '/api/hub', { op: 'like', id })).json.likes, 1);
  await call(f, 'POST', '/api/hub', { op: 'view', id }); await call(f, 'POST', '/api/hub', { op: 'view', id });
  const v = (await call(f, 'GET', '/api/auctions/' + id + '?full=1')).json;
  assert.deepStrictEqual([v.social.views, v.social.likes, v.social.liked], [2, 1, true]);
  assert.strictEqual(v.seller.verified, true); assert.strictEqual(v.seller.links.facebook.label, 'boy.glass');

  assert.strictEqual((await call(f, 'POST', '/api/hub', { op: 'comment', id, text: '   ' })).status, 400);
  const c1 = (await call(f, 'POST', '/api/hub', { op: 'comment', id, text: 'สวยมากค่ะ' })).json.comments;
  assert.strictEqual(c1.length, 1); assert.strictEqual(c1[0].canDelete, true);
  const c2 = (await call(s, 'POST', '/api/hub', { op: 'comment', id, text: 'ขอบคุณค่ะ' })).json.comments;
  assert.strictEqual(c2[1].isOwner, true);
  const other = await login('comStranger');
  assert.strictEqual((await call(other, 'POST', '/api/hub', { op: 'comment-delete', id, cid: c2[0].cid })).status, 403);
  assert.strictEqual((await call(s, 'POST', '/api/hub', { op: 'comment-delete', id, cid: c2[0].cid })).json.comments.length, 1, 'seller can remove a comment');
});

test('three reports hide a work; admin can restore it or ban the seller', async () => {
  const admin = await login('comAdmin'), s = await login('comSeller4');
  await setup(s); await apply(s, { proof: [pic(40)] }); await call(admin, 'POST', '/api/hub', { op: 'decide', uid: 'dev:comSeller4', decision: 'approve' });
  const id = (await mk(s, { images: [pic(41)] })).json.id;
  const r = [await login('comRep1'), await login('comRep2'), await login('comRep3')];
  assert.strictEqual((await call(s, 'POST', '/api/hub', { op: 'report', id, reason: 'stolen' })).status, 400, 'own work');
  await call(r[0], 'POST', '/api/hub', { op: 'report', id, reason: 'stolen' });
  assert.strictEqual((await call(r[0], 'POST', '/api/hub', { op: 'report', id, reason: 'stolen' })).json.count, 1, 'same person counts once');
  await call(r[1], 'POST', '/api/hub', { op: 'report', id, reason: 'fake' });
  assert.strictEqual((await call(r[2], 'GET', '/api/auctions/' + id)).status, 200, 'still visible below the threshold');
  const last = await call(r[2], 'POST', '/api/hub', { op: 'report', id, reason: 'scam' });
  assert.strictEqual(last.json.hidden, true);
  assert.strictEqual((await call(r[2], 'GET', '/api/auctions/' + id)).status, 404, 'hidden from others');
  assert.ok(!(await call(r[2], 'GET', '/api/auctions')).json.auctions.some((a) => a.id === id));
  assert.strictEqual((await call(s, 'GET', '/api/auctions/' + id)).status, 200, 'seller still sees it');
  assert.ok((await call(admin, 'GET', '/api/hub?op=admin')).json.reports.some((x) => x.id === id && x.hidden && x.count === 3));
  assert.strictEqual((await call(r[0], 'POST', `/api/auctions/${id}/bid`, { amount: 100 })).status, 400, 'no bids on a hidden work');

  await call(admin, 'POST', '/api/hub', { op: 'admin-auction', id, action: 'restore' });
  assert.strictEqual((await call(r[2], 'GET', '/api/auctions/' + id)).status, 200, 'restored');
  const ban = await call(admin, 'POST', '/api/hub', { op: 'admin-ban', uid: 'dev:comSeller4' });
  assert.strictEqual(ban.json.removed, 1);
  assert.strictEqual((await call(r[2], 'GET', '/api/auctions/' + id)).status, 404);
  assert.strictEqual((await mk(s)).status, 403);
});

test('auction with buy-now price: bid up to it, buy it instantly, and "timer starts at first bid"', async () => {
  const admin = await login('comAdmin'), s = await login('comSeller5'), b1 = await login('comBuyer1'), b2 = await login('comBuyer2');
  await setup(s); await apply(s, { proof: [pic(50)] }); await call(admin, 'POST', '/api/hub', { op: 'decide', uid: 'dev:comSeller5', decision: 'approve' });
  assert.strictEqual((await mk(s, { images: [pic(51)], buyNow: 105 })).status, 400, 'ends in 0');
  assert.strictEqual((await mk(s, { images: [pic(51)], buyNow: 100 })).status, 400, 'must beat the start price');
  const id = (await mk(s, { images: [pic(52)], startPrice: 100, buyNow: 500 })).json.id;
  let v = (await call(b1, 'GET', '/api/auctions/' + id)).json;
  assert.strictEqual(v.type, 'auction'); assert.strictEqual(v.buyNow, 500);
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { amount: 500 })).status, 400, 'a bid at the buy-now price must use buy-now');
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { amount: 200 })).status, 200);
  assert.strictEqual((await call(s, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 400, 'seller cannot buy');
  const bought = await call(b2, 'POST', `/api/auctions/${id}/bid`, { buy: true });
  assert.strictEqual(bought.status, 200); assert.strictEqual(bought.json.auction.status, 'closed');
  assert.strictEqual(bought.json.auction.current, 500); assert.strictEqual(bought.json.auction.isWinner, true);
  assert.strictEqual((await call(b1, 'POST', `/api/auctions/${id}/bid`, { buy: true })).status, 400, 'too late');
  assert.ok(JSON.stringify((await call(b1, 'GET', '/api/notifications')).json).includes('แซง'), 'the earlier bidder is told');

  const t = (await mk(s, { images: [pic(53)], afterFirstBid: true, runHours: 24 })).json.id;
  const before = (await call(b1, 'GET', '/api/auctions/' + t)).json;
  assert.strictEqual(before.afterFirstBid, true); assert.strictEqual(before.runMs, 24 * 36e5);
  assert.ok(before.endsAt - Date.now() > 13 * 864e5, 'far away until someone bids');
  const after = (await call(b1, 'POST', `/api/auctions/${t}/bid`, { amount: 100 })).json.auction;
  assert.ok(Math.abs(after.endsAt - (Date.now() + 24 * 36e5)) < 15000, 'countdown starts at the first bid');
});
