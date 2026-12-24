/* Checkout, paying the host, and the confirmation ticket. */
import { EV, S } from '../core/state.js';
import { gate } from './auth.js';
import { alertBox, aura, field, qrSVG } from '../components/cards.js';
import { $, esc } from '../core/util.js';
import { ic } from '../core/icons.js';
import { dayLabel, fLong, fTime, pkr } from '../core/time.js';
import { toast } from '../components/shell.js';
import { nav } from '../router.js';

export function viewCheckout() {
  const co = S.checkout;
  if (!co) return `<div class="wrap page-top auth ta-center"><h1 class="display h-md">Nothing in <em>checkout.</em></h1><p class="lede m-14-auto-24">Pick an event or a court first.</p><div class="row-wrap jc-center"><a class="btn btn-primary" href="/discover">Find a plan</a><a class="btn btn-ghost" href="/venues">Book a court</a></div></div>`;
  if (!S.me) return gate('Sign in to book', 'Bookings are tied to a verified account, so hosts know who’s coming and you can manage your plans.', '/checkout');
  const free = co.total === 0, b = co.booking;
  const steps = free ? ['Review', 'Details', 'Done'] : ['Review', 'Details', 'Pay the host', 'Done'];
  let stepIdx;
  if (!b) stepIdx = co.step - 1;
  else if (b.status === 'awaiting_payment') stepIdx = 2;
  else stepIdx = steps.length - 1;
  const stepper = `<div class="steps" aria-label="Checkout progress">${steps.map((s, i) => `<span class="${i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''}"${i === stepIdx ? ' aria-current="step"' : ''}><b>${i < stepIdx ? '✓' : i + 1}</b>${s}</span>`).join('')}</div>`;
  const holdInfo = co.type === 'venue' && !b ? alertBox('warn', 'clock', 'Slot held for you: <span class="timer num" id="holdTimer">10:00</span>. If the timer runs out, the slot is released.') : '';
  let main = '';
  if (b && b.status === 'awaiting_payment') main = `<div class="box stack"><h2 class="h-sm">Your spot is reserved. Now pay ${esc(b.hostName || 'the host')}.</h2>${payBox(b)}</div>`;
  else if (b) main = confirmHTML(co);
  else if (co.step === 1) main = `<div class="box stack"><h2 class="h-sm">Review your ${co.type === 'venue' ? 'booking' : free ? 'RSVP' : 'spot'}</h2>${itemBlock(co)}<div class="row-wrap"><button class="btn btn-primary" data-act="co-next">Continue <span class="arr">→</span></button><button class="btn btn-ghost" data-act="co-cancel">Cancel</button></div></div>`;
  else {
    const p = S.me;
    main = `<form class="box form-grid" data-form="co-details" novalidate><h2 class="h-sm full">Who’s ${co.type === 'venue' ? 'booking' : 'going'}?</h2>
      ${field('cd-name', 'Name on the booking', `<input id="cd-name" class="field" name="name" value="${esc(co.name || p.name)}" autocomplete="name">`)}
      ${field('cd-phone', 'Mobile', `<input id="cd-phone" class="field" type="tel" name="phone" value="${esc(co.phone || p.phone || '')}" autocomplete="tel">`, '', 'Shared with the host so they can match your payment.')}
      ${field('cd-email', 'Email for the confirmation', `<input id="cd-email" class="field" type="email" name="email" value="${esc(co.email || p.email || '')}">`, 'full')}
      ${co.age ? `<label class="check full"><input type="checkbox" name="ageConfirmed" id="cd-ageConfirmed"> Everyone on this booking is ${co.age} or older and will bring a CNIC or B-form.</label><div class="full" id="cd-ageConfirmed-msg"></div>` : ''}
      ${free ? '' : `<label class="check full"><input type="checkbox" name="policy" id="cd-policy"> I’ll pay the host within 24 hours, and I’ve read their refund rule: ${esc(S.boot.refundPolicies[co.refund])}</label><div class="full" id="cd-policy-msg"></div>`}
      <div class="full" id="cd-err" aria-live="polite"></div>
      <div class="full row-wrap"><button class="btn btn-primary" type="submit" id="detailsBtn">${free ? 'Confirm RSVP' : 'Reserve my spot'} <span class="arr">→</span></button><button type="button" class="btn btn-ghost" data-act="co-back">Back</button></div></form>`;
  }
  const heading = b ? (b.status === 'awaiting_payment' ? 'Reserved. Now <em>pay the host.</em>' : b.status === 'confirmed' ? 'Booked. Now <em>show up.</em>' : 'Sent. Waiting for <em>the host.</em>') : 'Almost <em>there.</em>';
  return `<div class="wrap page-top"><p class="eyebrow mb-10">Checkout</p><h1 class="display h-lg mb-20">${heading}</h1>${stepper}
    ${free ? '' : `<div class="demo-banner mb-22">${ic('info')}<span><b>fomo doesn’t take payments.</b> You pay the host directly to their own account, then tell us the transaction ID. The host confirms they received it. No fees.</span></div>`}</div>
    <div class="wrap co"><div class="stack minw-0">${holdInfo}${main}</div><aside class="box stack stick" aria-label="Order summary"><p class="eyebrow">Summary</p>${itemBlock(co, true)}
      <div class="stack gap-8"><div class="sumrow"><span class="muted">${esc(co.line)}</span><span class="num">${co.subtotal ? pkr(co.subtotal) : 'Free'}</span></div><div class="sumrow total"><span>${co.total ? 'You pay the host' : 'Total'}</span><span class="num">${co.total ? pkr(co.total) : 'Free'}</span></div><div class="sumrow"><span class="muted">fomo fee</span><span class="num">PKR 0</span></div></div><p class="note">${ic('refund')}${esc(S.boot.refundPolicies[co.refund])}</p></aside></div>`;
}
/** The host's payment details and the "I've paid" form. Shown only to the guest who reserved. */
export function payBox(b) {
  const p = b.payTo || {};
  const cash = p.method === 'Cash on arrival';
  const copyRow = (label, val, mono) => val ? `<div class="sumrow"><span class="muted">${label}</span><span class="row-wrap gap-8 nowrap"><b class="${mono ? 'mono' : ''} fs-14">${esc(val)}</b><button type="button" class="copy-btn" data-act="copy" data-text="${esc(val)}" aria-label="Copy ${label.toLowerCase()}">Copy</button></span></div>` : '';
  const deadline = b.payBy ? `${dayLabel(b.payBy)}, ${fTime.format(b.payBy)}` : '';
  return `<div class="paybox">
    ${b.hostNote ? alertBox('warn', 'alert', `<b>Message from the host:</b> ${esc(b.hostNote)}`) : ''}
    <div class="pb-amount"><span>Amount</span><b class="num">${pkr(b.total)}</b><button type="button" class="copy-btn" data-act="copy" data-text="${b.total}">Copy</button></div>
    <div class="stack gap-10">
      <div class="sumrow"><span class="muted">Pay with</span><b>${esc(p.method || 'Ask the host')}</b></div>
      ${copyRow('Account title', p.accountTitle)}${copyRow(p.method === 'Bank transfer' ? 'Account / IBAN' : 'Number', p.accountNumber, true)}${p.bank ? `<div class="sumrow"><span class="muted">Bank</span><b>${esc(p.bank)}</b></div>` : ''}
      ${copyRow('Reference to add', b.ref, true)}
    </div>
    ${p.note ? `<p class="note m-0">${ic('info')}${esc(p.note)}</p>` : ''}
    <p class="note m-0">${ic('clock')}${cash ? `Pay ${esc(b.hostName || 'the host')} in cash when you arrive. Confirm below so your spot is kept` : `Pay and mark it as sent by <b>${esc(deadline)}</b>, or the spot is released`}. fomo never sees or holds this money.</p>
    <form class="stack dash-top" data-form="mark-paid" data-ref="${esc(b.ref)}" novalidate>
      ${cash ? '<input type="hidden" name="txnId" value="CASH ON ARRIVAL">' : `<div class="form-grid gap-12">${field('mp-txn-' + b.ref, 'Transaction ID', `<input id="mp-txn-${esc(b.ref)}" class="field mono" name="txnId" maxlength="40" placeholder="From your JazzCash, Easypaisa or bank app" autocomplete="off">`, '', 'The host uses this to find your payment.')}${field('mp-from-' + b.ref, 'Sent from (optional)', `<input id="mp-from-${esc(b.ref)}" class="field" name="from" maxlength="60" placeholder="Your name or number">`)}</div>`}
      <div id="mp-err-${esc(b.ref)}" class="mp-err" aria-live="polite"></div>
      <div class="row-wrap"><button class="btn btn-primary" type="submit">${cash ? 'I’ll pay cash on arrival' : 'I’ve paid, tell the host'} <span class="arr">→</span></button></div>
    </form></div>`;
}
function itemBlock(co, small) {
  const cat = co.type === 'venue' ? 'sports' : (EV[co.itemId] ? EV[co.itemId].cat : 'community');
  return `<div class="row-wrap nowrap gap-14 ai-start"><div class="art co-thumb${small ? ' small' : ''}">${aura(cat, co.itemId, '')}</div><div class="minw-0"><b class="h-sm ${small ? 'fs-15' : 'fs-19'}">${esc(co.title)}</b><p class="muted m-6-0-0 fs-13_5">${fLong.format(co.whenTs)} · ${fTime.format(co.whenTs)} PKT<br>${esc(co.place)}</p></div></div>`;
}
export const BOOKING_TAG = { awaiting_payment: ['tag-warn', 'Awaiting your payment'], payment_sent: ['tag-violet', 'Paid · host to confirm'], confirmed: ['tag-green', 'Confirmed'], cancelled: ['tag-red', 'Cancelled'], declined: ['tag-red', 'Released by host'], expired: ['tag', 'Expired'] };
function confirmHTML(co) {
  const b = co.booking;
  const cat = co.type === 'venue' ? 'sports' : (EV[co.itemId] ? EV[co.itemId].cat : 'community');
  const ok = b.status === 'confirmed';
  const msg = ok ? `<b>${co.total === 0 ? 'You’re on the list.' : 'Booked. Now show up.'}</b> Reference <span class="mono">${esc(b.ref)}</span>.`
    : `<b>Payment sent.</b> ${esc(b.hostName || 'The host')} will check transaction <span class="mono">${esc(b.payment ? b.payment.txnId : '')}</span> and confirm your spot. You’ll see it change in My plans.`;
  return `<div class="stack gap-22">${alertBox(ok ? 'ok' : 'info', ok ? 'check' : 'clock', msg)}
    <div class="ticket"><div class="tmain">${aura(cat, b.ref, '')}<div class="tinfo"><p class="eyebrow">${co.type === 'venue' ? 'Court booking' : 'Your spot'} · ${esc(BOOKING_TAG[b.status] ? BOOKING_TAG[b.status][1] : b.status)}</p><b class="ticket-title">${esc(b.title)}</b><span class="fs-14">${fLong.format(b.whenTs)} · ${fTime.format(b.whenTs)} PKT</span><span class="muted fs-14">${esc(b.place)}</span><span class="mono mt-6">${esc(b.ref)} · ${esc(b.line)}</span></div></div><div class="tside">${qrSVG(b.ref)}<span class="mono fs-10_5">Show at entry</span></div></div>
    <div class="row-wrap"><a class="btn btn-primary" href="/account/bookings">See my plans</a><a class="btn btn-ghost" href="/discover">Find another plan</a></div>
    <p class="note">${ic('cal')}Cancel from My plans under the host’s rule shown above. Refunds come from the host, the same way you paid.</p></div>`;
}
export let holdTimer = null;
export function tickHold() {
  clearInterval(holdTimer);
  holdTimer = setInterval(() => {
    const co = S.checkout;
    if (!S.hold || !co || co.booking || co.type !== 'venue') { clearInterval(holdTimer); return; }
    const ms = S.hold.expiresAt - Date.now();
    if (ms <= 0) { clearInterval(holdTimer); const vid = co.itemId; S.hold = null; S.checkout = null; S.av = {}; toast('Your hold ran out and the slot was released.', 'clock'); nav('/venues/' + vid); return; }
    const el = $('#holdTimer'); if (el) el.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  }, 500);
}
