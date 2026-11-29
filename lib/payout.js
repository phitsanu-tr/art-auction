// Safety net around the seller's payout details (PromptPay number / bank QR): changing them is the way an account
// takeover would redirect buyers' money, so a change (a) needs an emailed code when the account has an email,
// (b) notifies the owner, and (c) pauses showing the new details to buyers for a while.
const { emailConfigured } = require('./auth');

// 24h in production; PAYOUT_HOLD_HOURS overrides (0 = off). Off elsewhere so local/test flows stay simple.
const holdMs = () => (process.env.PAYOUT_HOLD_HOURS !== undefined && process.env.PAYOUT_HOLD_HOURS !== ''
  ? Math.max(0, Number(process.env.PAYOUT_HOLD_HOURS) || 0) * 3600e3
  : (process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production' ? 24 * 3600e3 : 0));
const payoutSet = (u) => !!(u && (u.promptpay || u.hasQr));
const holdUntil = (u, now = Date.now()) => (u && u.payoutChangedAt && u.payoutChangedAt + holdMs() > now ? u.payoutChangedAt + holdMs() : 0);
const guardOn = (u) => !!(u && u.email && emailConfigured());
const maskEmail = (e) => String(e || '').replace(/^(.).*(@.*)$/, '$1***$2');

module.exports = { holdMs, payoutSet, holdUntil, guardOn, maskEmail };
