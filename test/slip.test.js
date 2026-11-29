const test = require('node:test');
const assert = require('node:assert');
const { parseSlipQr, satangOn } = require('../lib/slip');
const { crc16 } = require('../lib/promptpay');

const tlv = (t, v) => t + String(v.length).padStart(2, '0') + v;
function slipQr(ref, bank = '014', tamper = false) {
  const sub = tlv('00', '000001') + tlv('01', bank) + tlv('02', ref);
  let p = tlv('00', sub) + tlv('51', 'TH') + '9104';
  p += tamper ? '0000' : crc16(p);
  return p;
}

test('slip QR: parses bank + reference and checks the CRC', () => {
  const q = parseSlipQr(slipQr('0123456789ABCDEFGHIJ12345'));
  assert.strictEqual(q.bank, '014'); assert.strictEqual(q.ref, '0123456789ABCDEFGHIJ12345'); assert.strictEqual(q.crcOk, true);
  assert.strictEqual(parseSlipQr(slipQr('0123456789ABCDEFGHIJ12345', '014', true)).crcOk, false);
  assert.strictEqual(parseSlipQr('hello'), null);
  assert.strictEqual(parseSlipQr(''), null);
});

test('satang feature is off in tests unless forced', () => {
  assert.strictEqual(satangOn(), false);
  process.env.UNIQUE_SATANG = '1'; assert.strictEqual(satangOn(), true); delete process.env.UNIQUE_SATANG;
});
