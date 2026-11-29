const store = require('../lib/store');
const { send, readBody, wrap, fail } = require('../lib/http');
const { currentUser, publicUser, devMode, lineConfigured, facebookConfigured, googleConfigured, emailConfigured } = require('../lib/auth');
const { isValidPhone } = require('../lib/promptpay');
const { listPlans, plansOpen } = require('../lib/plans');
const { quotaLimit, quotaUsed, IMG_RE } = require('../lib/auctions');
const files = require('../lib/files');
const notify = require('../lib/notify');

module.exports = wrap(async (req, res) => {
  const user = await currentUser(req);
  if (req.method === 'POST') {
    if (!user) throw fail(401, 'กรุณาเข้าสู่ระบบก่อน');
    const b = await readBody(req);
    const phone = String(b.promptpay || '').replace(/\D/g, '');
    if (phone && !isValidPhone(phone)) throw fail(400, 'เบอร์ PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก');
    const method = b.payMethod === 'qr' ? 'qr' : 'promptpay';
    if (b.payQr !== undefined && b.payQr !== null && b.payQr !== '') {
      if (typeof b.payQr !== 'string' || b.payQr.length > 450000 || !IMG_RE.test(b.payQr)) throw fail(400, 'รูป QR ไม่ถูกต้องหรือใหญ่เกินไป');
      const url = await files.saveQr(user.id, b.payQr);
      if (url) user.payQrUrl = url; else delete user.payQrUrl;
      user.hasQr = true;
    }
    if (method === 'qr' && !user.hasQr) throw fail(400, 'กรุณาอัปโหลดรูป QR รับเงินของธนาคาร');
    user.payMethod = method;
    user.promptpay = phone;
    user.sellerName = String(b.sellerName || '').trim().slice(0, 40);
    await store.setJSON('user:' + user.id, user);
    return send(res, 200, { user: publicUser(user) });
  }
  if (user) await require('../lib/social').ensureKey(user.id); // so the public page /s/<key> works even before the first listing
  const out = { devMode: devMode(), providers: { line: lineConfigured(), facebook: facebookConfigured(), google: googleConfigured(), email: emailConfigured() }, user: publicUser(user), plans: listPlans(), plansOpen: plansOpen() };
  if (user) {
    const pf = notify.prefs(user);
    out.unread = await notify.unreadCount(user.id);
    out.notifyInfo = {
      email: { available: notify.emailOn(), address: user.email || '', on: pf.email },
      line: { available: notify.lineBotOn(), linked: !!user.lineUserId, on: pf.line, oaUrl: process.env.LINE_OA_URL || '' },
    };
  }
  if (user) out.quota = { used: await quotaUsed(user, Date.now()), limit: quotaLimit(user) };
  send(res, 200, out);
});
