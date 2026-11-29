const store = require('../lib/store');
const { send, readBody, wrap, fail } = require('../lib/http');
const { currentUser, publicUser, devMode, lineConfigured, facebookConfigured, googleConfigured, emailConfigured } = require('../lib/auth');
const { isValidPhone } = require('../lib/promptpay');
const { listPlans, plansOpen } = require('../lib/plans');
const { quotaLimit, quotaUsed, IMG_RE } = require('../lib/auctions');
const files = require('../lib/files');
const notify = require('../lib/notify');
const payout = require('../lib/payout');
const emailcode = require('../lib/emailcode');
const { sendMail } = require('../lib/mailer');

module.exports = wrap(async (req, res) => {
  const user = await currentUser(req);
  if (req.method === 'POST') {
    if (!user) throw fail(401, 'กรุณาเข้าสู่ระบบก่อน');
    const b = await readBody(req);
    if (b.action === 'payout-code') { // emailed code that must accompany a change of payout details
      if (!payout.guardOn(user)) throw fail(400, 'บัญชีนี้ไม่ต้องใช้รหัสยืนยัน');
      if ((await store.hit('rl:payout:' + user.id, 10 * 60 * 1000)) > 3) throw fail(429, 'ขอรหัสบ่อยเกินไป ลองใหม่ภายหลัง');
      const code = await emailcode.issue(emailcode.normalize(user.email));
      try { await sendMail(user.email, 'รหัสยืนยันการเปลี่ยนข้อมูลรับเงิน SiamCraft', `SiamCraft\nรหัสยืนยัน: ${code}\nใช้ยืนยันการเปลี่ยนข้อมูลรับเงินของคุณ ใช้ได้ 10 นาที\nถ้าคุณไม่ได้ทำรายการนี้ ห้ามบอกรหัสกับใคร`); }
      catch (e) { console.error('[payout-code]', e.message); throw fail(502, 'ส่งอีเมลไม่สำเร็จ ลองใหม่ภายหลัง'); }
      return send(res, 200, { ok: true, to: payout.maskEmail(user.email) });
    }
    if (b.action === 'export') return send(res, 200, await require('../lib/account').exportData(user));
    if (b.action === 'delete-account') {
      try { return send(res, 200, await require('../lib/account').deleteAccount(user, b.confirm)); }
      catch (e) { if (e.reasons) e.extra = { reasons: e.reasons }; throw e; }
    }
    if (b.action === 'delete-check') return send(res, 200, { reasons: await require('../lib/account').blockers(user) });
    const phone = String(b.promptpay || '').replace(/\D/g, '');
    if (phone && !isValidPhone(phone)) throw fail(400, 'เบอร์ PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก');
    const method = b.payMethod === 'qr' ? 'qr' : 'promptpay';
    const qrIn = b.payQr !== undefined && b.payQr !== null && b.payQr !== '';
    const changed = payout.payoutSet(user) && (phone !== (user.promptpay || '') || method !== (user.payMethod || 'promptpay') || qrIn);
    if (changed && payout.guardOn(user)) {
      if (!b.code) { const e = fail(428, 'ต้องยืนยันด้วยรหัสที่ส่งไปอีเมลก่อนเปลี่ยนข้อมูลรับเงิน'); e.needCode = true; throw e; }
      if (!(await emailcode.check(emailcode.normalize(user.email), b.code))) throw fail(403, 'รหัสไม่ถูกต้องหรือหมดอายุ');
    }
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
    if (changed) user.payoutChangedAt = Date.now();
    await store.setJSON('user:' + user.id, user);
    if (changed) {
      const hold = payout.holdMs();
      try {
        await notify.notify(user.id, { type: 'payout', title: 'มีการเปลี่ยนข้อมูลรับเงินของคุณ', body: (method === 'qr' ? 'วิธีรับเงิน: QR ธนาคาร' : 'วิธีรับเงิน: PromptPay ลงท้าย ' + phone.slice(-4)) + (hold ? ' · เพื่อความปลอดภัย ระบบพักการแสดงช่องทางโอนให้ผู้ซื้อ ' + Math.round(hold / 3600e3) + ' ชั่วโมง' : '') + ' · ถ้าไม่ใช่คุณ ให้ติดต่อเราทันที', path: '/account/payment' });
        if (hold) { // buyers get the same extra time the pause costs them
          for (const o of await require('../lib/auctions').listAuctions(Date.now())) {
            if (o.sellerId !== user.id || o.status !== 'closed' || !o.payment || o.payment.status !== 'awaiting') continue;
            await store.withLock('auction:' + o.id, async () => { const cur = await store.getJSON('auction:' + o.id); if (cur && cur.payment && cur.payment.status === 'awaiting') { cur.payment.deadline += hold; await store.setJSON('auction:' + o.id, cur); } });
          }
        }
      } catch (e) { console.error('[payout-change]', e.message); }
    }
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
