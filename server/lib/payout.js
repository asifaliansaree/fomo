'use strict';
const { PAYOUT_METHODS } = require('./domain');

/**
 * Reads a host's "how guests pay me" details from a request body, using a Checker.
 * Like Airbnb's payout settings, except the money goes straight from guest to host:
 * FOMO only shows these details to people who have reserved a spot.
 */
function readPayout(c, raw, { required }) {
  const p = raw && typeof raw === 'object' ? raw : null;
  if (!p || !p.method) {
    if (required) c.fail('payoutMethod', 'Add how guests should pay you.');
    return null;
  }
  if (!PAYOUT_METHODS.includes(p.method)) { c.fail('payoutMethod', 'Choose a payment method.'); return null; }
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const out = { method: p.method, accountTitle: str(p.accountTitle), accountNumber: str(p.accountNumber), bank: str(p.bank), note: str(p.note) };
  if (p.method !== 'Cash on arrival') {
    if (out.accountTitle.length < 2 || out.accountTitle.length > 60) c.fail('payoutTitle', 'Enter the account holder’s name.');
    if (!/^[A-Za-z0-9 +\-]{4,40}$/.test(out.accountNumber)) c.fail('payoutNumber', 'Enter the wallet number, account number or IBAN (letters, digits and spaces only).');
    if (p.method === 'Bank transfer' && (out.bank.length < 2 || out.bank.length > 40)) c.fail('payoutBank', 'Enter the bank name.');
  }
  if (out.note.length > 200) c.fail('payoutNote', 'Keep the payment note under 200 characters.');
  return out;
}

module.exports = { readPayout };
