// Admin back office helpers: platform numbers, user list, audit trail.
const store = require('./store');
const { fail } = require('./http');
const sellers = require('./sellers');
const auctionsLib = require('./auctions');

const need = (u) => { if (!sellers.isAdmin(u)) throw fail(403, 'เฉพาะแอดมิน'); };

async function audit(admin, action, target, note) {
  try {
    await store.withLock('audit', async () => {
      const l = (await store.getJSON('audit')) || [];
      l.unshift({ at: Date.now(), by: admin.id, byName: admin.name, action, target: String(target || '').slice(0, 60), note: String(note || '').slice(0, 200) });
      await store.setJSON('audit', l.slice(0, 300));
    });
  } catch { /* the trail must never block the action */ }
}

async function stats(admin, now = Date.now()) {
  need(admin);
  const all = (await auctionsLib.listAuctions(now)).filter((a) => !a.demo);
  const users = (await store.smembers('users')) || [];
  const week = now - 7 * 864e5;
  const conf = all.filter((a) => a.status === 'closed' && a.payment && a.payment.status === 'confirmed');
  return {
    users: users.length, applicants: ((await store.smembers('applicants')) || []).length,
    works: all.length, open: all.filter((a) => a.status === 'open').length, new7d: all.filter((a) => a.createdAt > week).length,
    closed: all.filter((a) => a.status === 'closed').length, paid: conf.length, gmv: conf.reduce((t, a) => t + (a.payment.amount || a.current), 0),
    unpaid: all.filter((a) => a.payment && a.payment.status === 'unpaid').length, awaiting: all.filter((a) => a.payment && ['awaiting', 'reported'].includes(a.payment.status)).length,
    disputes: ((await store.smembers('disputes')) || []).length, reported: ((await store.smembers('reported')) || []).length,
  };
}

async function userList(admin, q) {
  need(admin);
  const ids = (await store.smembers('users')) || [];
  const rows = (await store.mgetJSON(ids.map((i) => 'user:' + i))).filter((u) => u && !u.deleted);
  const s = String(q || '').trim().toLowerCase();
  return rows.filter((u) => !s || [u.name, u.sellerName, u.email, u.id].join(' ').toLowerCase().includes(s))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 100)
    .map((u) => ({ id: u.id, name: u.name, email: u.email ? u.email.replace(/^(.).*(@.*)$/, '$1***$2') : '', createdAt: u.createdAt || 0, plan: u.plan, strikes: u.strikes || 0, blocked: !!u.blocked, seller: sellers.sellerStatus(u), logins: u.logins || [] }));
}

async function auditList(admin) { need(admin); return (await store.getJSON('audit')) || []; }

module.exports = { audit, stats, userList, auditList };
