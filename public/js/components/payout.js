/* “How guests pay you” form fields, shared by hosting pages. */
import { field } from './cards.js';
import { esc } from '../core/util.js';
import { F } from '../actions.js';

const PAY_METHODS = ['JazzCash', 'Easypaisa', 'Raast', 'Bank transfer', 'Cash on arrival'];
/** "How guests pay you" fields, shared by the create form and the payment-details form. */
export function payoutFields(px, p) {
  p = p || {};
  const m = p.method || 'JazzCash';
  return `${field(px + '-pm', 'Guests pay you by', `<select id="${px}-pm" class="field" name="payoutMethod" data-act-change="pm-method">${PAY_METHODS.map((x) => `<option${x === m ? ' selected' : ''}>${x}</option>`).join('')}</select>`)}
    ${field(px + '-pt', 'Account holder name', `<input id="${px}-pt" class="field" name="payoutTitle" maxlength="60" value="${esc(p.accountTitle || '')}" placeholder="As it appears in the app or bank">`, 'pm-acct' + (m === 'Cash on arrival' ? ' is-hidden' : ''))}
    ${field(px + '-pn', m === 'Bank transfer' ? 'Account number or IBAN' : 'Wallet / Raast number', `<input id="${px}-pn" class="field mono" name="payoutNumber" maxlength="40" value="${esc(p.accountNumber || '')}" placeholder="${m === 'Bank transfer' ? 'PK36 XXXX 0000 0000 0000 0000' : '0312 3456789'}">`, 'pm-acct' + (m === 'Cash on arrival' ? ' is-hidden' : ''))}
    ${field(px + '-pb', 'Bank', `<input id="${px}-pb" class="field" name="payoutBank" maxlength="40" value="${esc(p.bank || '')}" placeholder="Meezan, HBL, UBL…">`, 'pm-bank' + (m === 'Bank transfer' ? '' : ' is-hidden'))}
    ${field(px + '-pnote', 'Note for guests (optional)', `<input id="${px}-pnote" class="field" name="payoutNote" maxlength="200" value="${esc(p.note || '')}" placeholder="Add your booking reference in the message">`, 'full')}`;
}
export const readPayoutForm = (f) => ({ method: F(f, 'payoutMethod').value, accountTitle: F(f, 'payoutTitle').value, accountNumber: F(f, 'payoutNumber').value, bank: F(f, 'payoutBank').value, note: F(f, 'payoutNote').value });
export function payoutSummary(p) {
  if (!p) return '<span class="muted">Not added yet. You need this before listing a paid event.</span>';
  return `<b>${esc(p.method)}</b>${p.method === 'Cash on arrival' ? '' : ` · ${esc(p.accountTitle)} · <span class="mono">${esc(p.accountNumber)}</span>${p.bank ? ' · ' + esc(p.bank) : ''}`}`;
}
