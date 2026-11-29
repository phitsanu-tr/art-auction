// Local simulation: 10 made-up customers bid on 3 made-up auctions, one closes and gets paid.
// Runs entirely in memory (no Redis), so it never touches real data. Usage: node scripts/simulate-customers.js
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.LINE_CHANNEL_ID;
process.env.PLANS_OPEN = '1'; process.env.DEMO_DATA = '0';
const { createServer } = require('../dev-server');
const store = require('../lib/store');

const NAMES = ['Mali', 'Somchai', 'Ploy', 'Napat', 'Kanya', 'Tanawat', 'Pimchanok', 'Arthit', 'Sirin', 'Wichai'];
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
let base;
const login = async (n) => (await fetch(`${base}/api/auth/dev?name=${n}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const call = async (c, m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', Cookie: c }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
const rnd = (n) => Math.floor(Math.random() * n);

(async () => {
  const server = createServer(); await new Promise((r) => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
  const seller = await login('SellerArt');
  await call(seller, 'POST', '/api/me', { sellerName: 'Sim Studio', promptpay: '0812345678' });
  const titles = ['Amber crab pendant', 'Blue whale frame', 'Mint turtle charm'];
  const ids = [];
  for (const t of titles) ids.push((await call(seller, 'POST', '/api/auctions', { title: t, startPrice: 300, endsAt: Date.now() + 3_600_000, images: [IMG, IMG] })).json.id);

  const customers = [];
  for (const n of NAMES) customers.push({ name: n, cookie: await login(n), bids: 0, top: 0, won: 0, spent: 0 });
  // each customer bids 1-3 times on random auctions, always the minimum next price + a random extra step
  for (let round = 0; round < 4; round++) for (const c of customers) {
    if (Math.random() < 0.35) continue;
    const id = ids[rnd(ids.length)];
    const cur = (await call(c.cookie, 'GET', '/api/auctions/' + id)).json;
    const r = await call(c.cookie, 'POST', `/api/auctions/${id}/bid`, { amount: cur.minNext + 10 * rnd(5) });
    if (r.status === 200) c.bids++;
  }
  // close the first auction (move its end time into the past) and let its winner report payment
  const a = await store.getJSON('auction:' + ids[0]); a.endsAt = Date.now() - 1000; await store.setJSON('auction:' + ids[0], a);
  const closed = (await call(seller, 'GET', '/api/auctions/' + ids[0])).json;
  const winner = customers.find((c) => closed.winnerName && closed.winnerName.startsWith(c.name));
  let payStatus = 'no winner';
  if (winner) { const r = await call(winner.cookie, 'POST', `/api/auctions/${ids[0]}/pay`, { slip: IMG, remote: false }); payStatus = r.status === 200 ? 'reported' : 'err ' + r.status; }

  console.log('\nลูกค้าจำลอง (ในหน่วยความจำ ไม่แตะข้อมูลจริง)\n');
  console.log('ชื่อ'.padEnd(12), 'บิท(ครั้ง)', ' นำอยู่ตอนนี้(งาน)');
  for (const id of ids) {
    const v = (await call(seller, 'GET', '/api/auctions/' + id)).json;
    for (const c of customers) if (v.topBidder && v.topBidder.startsWith(c.name)) { c.top++; if (v.status === 'closed') { c.won++; c.spent += v.current; } }
  }
  for (const c of customers) console.log(c.name.padEnd(12), String(c.bids).padEnd(10), c.top);
  console.log('\nงาน:');
  for (const id of ids) { const v = (await call(seller, 'GET', '/api/auctions/' + id)).json; console.log(' ', v.title.padEnd(22), v.status.padEnd(8), 'ราคา', v.current, 'บิท', v.bidCount, v.status === 'closed' ? 'ผู้ชนะ ' + v.winnerName : 'นำโดย ' + v.topBidder); }
  console.log('\nชำระเงินงานที่ปิด:', payStatus);
  server.close(); process.exit(0);
})();
