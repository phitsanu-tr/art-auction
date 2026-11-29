const { redirect, setCookie, wrap } = require('../http');

module.exports = wrap(async (req, res) => {
  setCookie(res, 'sid', '', { maxAge: 0 });
  redirect(res, '/');
});
