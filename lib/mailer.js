// Sends mail through Resend's REST API (https://resend.com). Needs RESEND_API_KEY and EMAIL_FROM.
async function sendMail(to, subject, text) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!r.ok) {
    let detail = '';
    try { detail = (await r.json()).message || ''; } catch { /* not JSON */ }
    const e = new Error('mail ' + r.status + ': ' + detail);
    e.mailStatus = r.status;
    throw e;
  }
}
module.exports = { sendMail };
