// Sends mail through Resend's REST API (https://resend.com). Needs RESEND_API_KEY and EMAIL_FROM.
async function sendMail(to, subject, text) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!r.ok) throw new Error('mail: ' + r.status);
}
module.exports = { sendMail };
