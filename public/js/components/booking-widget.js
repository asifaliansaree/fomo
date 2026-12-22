/* The court booking widget: date, court, time slot. */
import { S, VEN } from '../core/state.js';
import { $, esc, reduceMotion } from '../core/util.js';
import { dayLabel, dayStart, fDm, fLong, fWd, hourLabel, pkr, ymd } from '../core/time.js';
import { alertBox, slotPrice, slotState } from './cards.js';
import { ic } from '../core/icons.js';
import { API } from '../core/api.js';

export function bwShell(scope, venueId, withPicker) {
  if (!S.bw[scope]) S.bw[scope] = { venueId, off: 0, court: 0, hour: null, loading: false };
  S.bw[scope].venueId = venueId;
  return `<div class="bw" id="bw-${scope}" data-scope="${scope}" data-picker="${withPicker ? 1 : 0}">${bwInner(scope, withPicker)}</div>`;
}
function bwInner(scope, withPicker) {
  const st = S.bw[scope], v = VEN[st.venueId];
  const step = st.hour == null ? 2 : 3;
  const head = `<div class="row-wrap jc-between ai-start"><div><p class="eyebrow">Book a court</p><p class="h-sm mt-4">${withPicker ? 'Pick a slot, see the price' : 'Choose a time'}</p></div><div class="bw-steps" aria-hidden="true"><span class="on"><b>1</b>Date</span><span class="${step >= 2 ? 'on' : ''}"><b>2</b>Slot</span><span class="${step >= 3 ? 'on' : ''}"><b>3</b>Price</span></div></div>`;
  const picker = withPicker ? `<div><label class="flabel" for="bwv-${scope}">Venue</label><select class="field" id="bwv-${scope}" data-bw="venue">${S.boot.venues.map((x) => `<option value="${x.id}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)} · ${esc(x.sport)} · ${esc(x.area)}</option>`).join('')}</select></div>` : '';
  let dates = `<div><span class="flabel" id="bwd-${scope}">Date</span><div class="dates" role="group" aria-labelledby="bwd-${scope}">`;
  for (let o = 0; o < 7; o++) { const ts = dayStart(o) + 12 * 3600e3; dates += `<button class="date-btn" data-act="bw-date" data-off="${o}" aria-pressed="${st.off === o}"><span class="dw">${o === 0 ? 'Today' : fWd.format(ts)}</span> <span class="dd num">${fDm.format(ts).split(' ')[0]}</span><span class="sr">, ${fLong.format(ts)}</span></button>`; }
  dates += '</div></div>';
  const courts = v.courts.length > 1 ? `<div><span class="flabel">Court</span><div class="row-wrap">${v.courts.map((c, i) => `<button class="chip" data-act="bw-court" data-ci="${i}" aria-pressed="${st.court === i}">${esc(c)}</button>`).join('')}</div></div>` : '';
  let slots;
  const known = !!S.av[ymd(dayStart(st.off))];
  if (st.loading || !known) {
    st.skel = true;
    slots = '<div class="slots" aria-busy="true">' + skelTiles(v.close - v.open) + '</div><p class="sr" role="status">Loading availability</p>';
  } else {
    const list = []; let openN = 0;
    for (let h = v.open; h < v.close; h++) { const s = slotState(v, st.court, st.off, h); if (s === 'open' || s === 'yours') openN++; list.push([h, s]); }
    slots = openN === 0 ? alertBox('warn', 'alert', '<b>No open slots on this day.</b> Try another date or court.') : '';
    // Skeleton handoff: if a skeleton was on screen, lay an identical one over the real slots and let its shimmer wipe it away.
    const veil = st.skel && !reduceMotion ? `<div class="slots skel-veil" aria-hidden="true">${skelTiles(list.length)}</div>` : '';
    st.skel = false;
    slots += `<div class="slots-wrap"><div class="slots" role="group" aria-label="Time slots">${list.map(([h, s]) => {
      const na = !(s === 'open' || s === 'yours'); const sel = st.hour === h && !na;
      const lab = s === 'booked' ? 'Booked' : s === 'past' ? 'Past' : s === 'held' ? 'On hold' : s === 'yours' ? 'Your hold' : pkr(slotPrice(v, h)).replace('PKR ', '');
      return `<button class="slot" data-act="bw-slot" data-h="${h}" aria-pressed="${sel}"${na ? ' aria-disabled="true"' : ''}><span class="tm">${hourLabel(h)}</span> <small>${lab}</small><span class="sr">, until ${hourLabel(h + 1)}${na ? '' : ', available, ' + pkr(slotPrice(v, h))}</span></button>`;
    }).join('')}</div>${veil}</div><div class="legend" aria-hidden="true"><span><i class="av"></i>Available</span><span><i class="sel"></i>Selected</span><span><i class="na"></i>Booked or past</span></div>`;
  }
  let sum = '';
  if (st.hour != null && !st.loading && known) {
    const price = slotPrice(v, st.hour);
    sum = `<div class="stack gap-8"><div class="sumrow"><span>${esc(v.courts[st.court])}, ${dayLabel(dayStart(st.off))}, ${hourLabel(st.hour)} to ${hourLabel(st.hour + 1)}</span><span class="num">${pkr(price)}</span></div><div class="sumrow total"><span>You pay the venue</span><span class="num">${pkr(price)}</span></div></div>
      <button class="btn btn-primary btn-block" data-act="bw-continue">Reserve this slot <span class="arr">→</span></button><p class="note">${ic('lock')}We hold it for 10 minutes while you add your details. Then you pay ${esc(v.name)} directly${v.payWith ? ` (${esc(v.payWith)})` : ''}. No fees.</p>`;
  } else if (!st.loading && known) sum = `<p class="note">${ic('info')}Pick an open slot to see the price. Evening rates apply from 5 PM.</p>`;
  return head + picker + dates + courts + slots + sum;
}
const skelTiles = (n) => Array.from({ length: n }, () => '<div class="skel h-52"></div>').join('');
export function renderBW(scope) { const el = $(`#bw-${scope}`); if (el) el.innerHTML = bwInner(scope, el.getAttribute('data-picker') === '1'); }
export async function ensureAv(off, force) {
  const d = ymd(dayStart(off));
  const cur = S.av[d];
  if (cur && !force && Date.now() - cur.at < 20000) return;
  const r = await API.get('/api/availability?date=' + d);
  S.av[d] = { at: Date.now(), venues: r.venues };
}
