// Seller plans. Names are formal Thai; internal ids stay free/standard/premium.
// During the launch period (PLANS_OPEN is not '0') every seller gets the top plan's limit for free.
const n = (k, d) => Number(process.env[k]) || d;
const PLAN_DEFS = [
  { id: 'free', name: 'ฟรี', price: 0, founder: 0, env: 'FREE_AUCTIONS_PER_MONTH', def: 2 },
  { id: 'standard', name: 'Standard', price: 99, founder: 69, env: 'STANDARD_AUCTIONS_PER_MONTH', def: 10 },
  { id: 'premium', name: 'Premium', price: 199, founder: 149, env: 'PREMIUM_AUCTIONS_PER_MONTH', def: 30 },
];
const plansOpen = () => process.env.PLANS_OPEN !== '0';
const listPlans = () => PLAN_DEFS.map((p) => ({ id: p.id, name: p.name, price: p.price, founder: p.founder, yearlyMonths: 10, limit: n(p.env, p.def) }));
function limitFor(user) {
  const plans = listPlans();
  const top = plans[plans.length - 1].limit;
  const mine = (plans.find((p) => p.id === user.plan) || plans[0]).limit;
  return plansOpen() ? Math.max(mine, top) : mine;
}
module.exports = { listPlans, limitFor, plansOpen };
