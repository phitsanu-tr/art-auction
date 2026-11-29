// PromptPay (Thai QR payment) EMVCo payload builder for a mobile-number ID.
function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const tlv = (tag, value) => tag + String(value.length).padStart(2, '0') + value;

function isValidPhone(phone) {
  return /^0[689]\d{8}$/.test(String(phone || '').replace(/\D/g, ''));
}

// phone: 10-digit Thai mobile number, amount: number (baht) or 0 for "any amount"
function buildPayload(phone, amount) {
  const digits = String(phone).replace(/\D/g, '');
  if (!isValidPhone(digits)) throw new Error('เบอร์ PromptPay ไม่ถูกต้อง');
  const target = '0066' + digits.slice(1);
  const merchant = tlv('00', 'A000000677010111') + tlv('01', target);
  let p = tlv('00', '01') + tlv('01', amount > 0 ? '12' : '11') + tlv('29', merchant) + tlv('58', 'TH') + tlv('53', '764');
  if (amount > 0) p += tlv('54', Number(amount).toFixed(2));
  p += '6304';
  return p + crc16(p);
}

module.exports = { crc16, buildPayload, isValidPhone };
