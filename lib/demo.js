// Demo data so the site looks alive before real artists post. On by default so the site looks alive; set DEMO_DATA=0 (Vercel env) before the real launch
// to hide them everywhere: demo auctions are then hidden everywhere. Nobody can bid on or pay for them.
const store = require('./store');

const demoOn = () => process.env.DEMO_DATA !== '0';
const H = 3600e3;

const SELLERS = ['มะลิ ซีกลาส', 'ลุงต้น แก้วทะเล', 'Nong Frosted Studio', 'ฟ้าใส Glass Art', 'บ้านพลอย Handmade', 'ทะเลสีส้ม'];
const BIDDERS = ['น้องฟ้า', 'พี่แจ๋ว', 'Kanokwan', 'ต้นกล้า', 'May_M', 'ป้าหน่อย', 'Pim', 'โจ้ กรุงเทพ'];

// [id, seller, title, art, startPrice, bidCount, hoursLeft (negative = already ended), description]
const ITEMS = [
  ['de000001', 0, 'ปลาสีฟ้า ตัวน้อยว่ายน้ำ', 'fish-sky', 400, 7, 5, 'แก้วทะเลสีฟ้าฝ้าสวย เพ้นท์ตาและครีบมือทีละเส้น ติดกรอบไม้ ขนาด A5'],
  ['de000002', 1, 'เต่าทะเลสีเขียวมิ้นต์', 'turtle-mint', 500, 11, 2.2, 'แก้วทะเลเขียวมิ้นต์ ทรงกลมสมบูรณ์ ตัดมาเป็นกระดองพอดี ใส่กรอบพร้อมแขวน'],
  ['de000003', 2, 'แมงกะพรุนสีม่วงลาเวนเดอร์', 'jellyfish-lilac', 400, 4, 26, 'เก็บจากหาดภูเก็ต วาดหนวดด้วยปากกากันน้ำ ชิ้นเดียวในโลก'],
  ['de000004', 3, 'ปูแดงขี้อาย', 'crab-coral', 600, 9, 9, 'ปูตัวนี้ใช้แก้วทะเลสีส้มอมแดง ยาวประมาณ 3 ซม. วาดก้ามและขาเสริม'],
  ['de000005', 4, 'วาฬน้อยพ่นน้ำ', 'whale-blue', 450, 5, 47, 'วาฬสีฟ้าเข้ม แก้วทรงหยดน้ำ วาดน้ำพุและท้องสีขาว'],
  ['de000006', 5, 'ดาวทะเลสีเหลือง', 'starfish-lemon', 400, 0, 70, 'ดาวทะเลแก้วเหลืองอ่อน วาดจุดบนตัว เหมาะเป็นของขวัญ'],
  ['de000007', 0, 'ปลาการ์ตูนสีส้มอมชมพู', 'fish-coral', 450, 13, 0.7, 'ใกล้ปิดประมูลแล้ว! ปลาแก้วสีปะการัง วาดแก้มแดงน่ารัก'],
  ['de000008', 1, 'แมงกะพรุนชมพูหวาน', 'jellyfish-rose', 400, 6, 14, 'แก้วทะเลชมพูพาสเทล ผิวฝ้าเนียน วาดหนวดยาว 5 เส้น'],
  ['de000009', 2, 'ปูทองตัวเล็ก', 'crab-amber', 500, 3, 120, 'ปูสีอำพัน แก้วทะเลหายาก ติดบนกระดาษสีน้ำ'],
  ['de000010', 3, 'เต่าเหลืองทอง', 'turtle-lemon', 550, 8, 33, 'ชุดเต่าทะเลสีเหลือง แก้วทะเลโปร่งแสง วาดลายกระดองมือ'],
  ['de000011', 4, 'วาฬฟ้าใส (ปิดแล้ว)', 'whale-sky', 400, 10, -30, 'ตัวอย่างงานที่ปิดประมูลแล้ว'],
  ['de000012', 5, 'ดาวทะเลสีส้ม (ปิดแล้ว)', 'starfish-amber', 400, 6, -75, 'ตัวอย่างงานที่ปิดประมูลแล้ว'],
];

function build(now) {
  return ITEMS.map(([id, s, title, art, startPrice, n, hrs, desc]) => {
    const bids = [];
    let price = startPrice;
    for (let i = 0; i < n; i++) {
      bids.unshift({ uid: 'demo:' + (i % BIDDERS.length), name: BIDDERS[(i + s) % BIDDERS.length], amount: price, at: now - (n - i) * 40 * 60e3 });
      price += 10 * (1 + ((i * 7 + s) % 4));
    }
    const last = bids[0];
    return {
      id, demo: true, sellerId: 'demo:seller' + s, sellerName: SELLERS[s], title, desc,
      category: /jellyfish|starfish/.test(art) ? 'jelly' : 'animals',
      imageCount: 1, images: [`/demo/${art}.svg`], startPrice, minStep: 10,
      current: n ? last.amount : startPrice, currentBidderId: n ? last.uid : null, currentBidderName: n ? last.name : '',
      bids, endsAt: now + Math.round(hrs * H), status: 'open', shipping: 100, remoteExtra: 30, createdAt: now - (80 - hrs / 2) * 60e3,
    };
  });
}

// Writes the demo auctions once per version marker. Safe to call on every list request.
let seeded = -1; // once seeded, a warm server instance skips the check
async function ensureDemo(now = Date.now()) {
  if (!demoOn() || seeded === store._epoch()) return;
  if (await store.getRaw('demo:seeded:v1')) { seeded = store._epoch(); return; }
  for (const a of build(now)) {
    if (await store.getJSON('auction:' + a.id)) continue;
    await store.setJSON('auction:' + a.id, a);
    await store.sadd('auctions', a.id);
  }
  await store.setRaw('demo:seeded:v1', String(now));
  seeded = store._epoch();
}

module.exports = { demoOn, ensureDemo };
