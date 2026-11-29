const store = require('../lib/store');
const { send, readBody, wrap, fail } = require('../lib/http');
const { currentUser, publicUser, devMode, lineConfigured, facebookConfigured, googleConfigured, emailConfigured } = require('../lib/auth');
const { isValidPhone } = require('../lib/promptpay');
const { listPlans, plansOpen } = require('../lib/plans');
const { quotaLimit, quotaUsed } = require('../lib/auctions');

module.exports = wrap(async (req, res) => {
  const user = await currentUser(req);
  if (req.method === 'POST') {
    if (!user) throw fail(401, 'กรุณาเข้าสู่ระบบก่อน');
    const b = await readBody(req);
    const phone = String(b.promptpay || '').replace(/\D/g, '');
    if (phone && !isValidPhone(phone)) throw fail(400, 'เบอร์ PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก');
    user.promptpay = phone;
    user.sellerName = String(b.sellerName || '').trim().slice(0, 40);
    await store.setJSON('user:' + user.id, user);
    return send(res, 200, { user: publicUser(user) });
  }
  const out = { devMode: devMode(), providers: { line: lineConfigured(), facebook: facebookConfigured(), google: googleConfigured(), email: emailConfigured() }, user: publicUser(user), plans: listPlans(), plansOpen: plansOpen() };
  if (user) out.quota = { used: await quotaUsed(user, Date.now()), limit: quotaLimit(user) };
  send(res, 200, out);
});
