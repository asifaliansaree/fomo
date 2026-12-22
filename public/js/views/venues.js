/* Venues list and venue page. */
import { cityPairs, plural, S, sportList, VEN, VR } from '../core/state.js';
import { aura, mapPlate, slotState, venueCard } from '../components/cards.js';
import { dayLabel, dayStart, fDm, fLong, fWd, hourLabel, pkr } from '../core/time.js';
import { distOf, fmtKm, locLabel } from '../core/nearby.js';
import { esc } from '../core/util.js';
import { view404 } from './info.js';
import { ic } from '../core/icons.js';
import { reviewBox } from './home.js';
import { bwShell } from '../components/booking-widget.js';

function venueMatches(v) {
  const f = S.vf;
  if (f.city !== 'all' && v.city !== f.city) return false;
  if (f.sport !== 'all' && !(v.sports || []).includes(f.sport)) return false;
  if (f.inout === 'indoor' && !v.indoor) return false;
  if (f.inout === 'outdoor' && v.indoor) return false;
  if (f.max !== 'any' && v.price > +f.max) return false;
  if (f.time !== 'any') {
    const [a, b] = { morning: [6, 12], afternoon: [12, 17], evening: [17, 24] }[f.time];
    let ok = false;
    v.courts.forEach((_, ci) => { for (let h = Math.max(a, v.open); h < Math.min(b, v.close); h++) if (slotState(v, ci, f.off, h) === 'open') ok = true; });
    if (!ok) return false;
  }
  return true;
}
const vsel = (id, key, label, opts, val) => `<div><label for="${id}" class="sr">${label}</label><select id="${id}" class="field" data-vfilter="${key}">${opts.map(([v, l]) => `<option value="${v}"${v === val ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
/** Max price per hour as a slider. The far right end means any price. Its bubble swings with drag speed (see tiltRange). */
export const vrLabel = (v) => (+v >= VR.max ? 'Any price' : `Up to ${pkr(+v)}/hr`);
function priceRange(cur) {
  const v = cur === 'any' ? VR.max : Math.min(VR.max, Math.max(VR.min, +cur || VR.max));
  return `<div class="vrange" style="--p:${(v - VR.min) / (VR.max - VR.min)}"><div class="vr-top"><label for="vmax">Price</label><b class="vr-val">${vrLabel(v)}</b></div>
    <input type="range" id="vmax" class="vr-in" min="${VR.min}" max="${VR.max}" step="${VR.step}" value="${v}" data-vfilter="max" aria-valuetext="${vrLabel(v)}">
    <output class="vr-bubble" for="vmax" aria-hidden="true">${vrLabel(v).replace('/hr', '')}</output></div>`;
}
export function viewVenues() {
  const f = S.vf, vs = S.boot.venues.filter(venueMatches);
  if (S.loc) vs.sort((a, b) => distOf(a) - distOf(b));
  let dates = '';
  for (let o = 0; o < 7; o++) { const ts = dayStart(o) + 12 * 3600e3; dates += `<button class="date-btn" data-act="vf-date" data-off="${o}" aria-pressed="${f.off === o}"><span class="dw">${o === 0 ? 'Today' : fWd.format(ts)}</span> <span class="dd num">${fDm.format(ts).split(' ')[0]}</span><span class="sr">, ${fLong.format(ts)}</span></button>`; }
  return `<div class="wrap page-top"><p class="eyebrow mb-10">Venues · ${plural(S.boot.venues.length, 'venue')}</p><h1 class="display h-xl">Less calling.<br><em>More playing.</em></h1><p class="lede mt-14">Courts and grounds that run their own calendars on fomo. If it shows open, it’s open.</p></div>
    <div class="filterbar mt-26"><div class="wrap"><form class="fb-row" data-form="vfilters" aria-label="Filter venues">
      ${vsel('vcity', 'city', 'City', cityPairs(), f.city)}
      ${vsel('vsport', 'sport', 'Sport', [['all', 'All sports']].concat(sportList().map((x) => [x, x])), f.sport)}
      ${vsel('vtime', 'time', 'Time', [['any', 'Any time'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening, 5 PM on']], f.time)}
      ${priceRange(f.max)}
      ${vsel('vio', 'inout', 'Setting', [['any', 'Indoor or outdoor'], ['indoor', 'Indoor'], ['outdoor', 'Outdoor']], f.inout)}
    </form><div class="dates mt-10" role="group" aria-label="Date">${dates}</div></div></div>
    <div class="wrap py-30-90"><h2 class="h-sm num mb-22" aria-live="polite">${vs.length} venue${vs.length === 1 ? '' : 's'} · ${dayLabel(dayStart(f.off))}${S.loc ? ` · <span class="muted fw-500">nearest to ${esc(locLabel())} first</span>` : ` · <button class="link fw-500" data-act="loc-ask">sort by distance</button>`}</h2>
    ${vs.length ? `<div class="vcards cols-fill-280">${vs.map(venueCard).join('')}</div>` : '<div class="empty"><p class="display">No courts <em>match.</em></p><p class="muted m-0">Try another time of day or a higher price limit.</p><button class="btn btn-primary btn-sm" data-act="vf-reset">Reset filters</button></div>'}</div>`;
}
export function viewVenue(id) {
  const v = VEN[id]; if (!v) return view404();
  return `<div class="wrap"><section class="dhero"><div class="art">${aura('sports', v.id + 'hero', v.sport.toLowerCase())}</div>
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/venues">Venues</a><span aria-hidden="true">/</span><span>${esc(v.sport)}</span></nav>
    <h1 class="display">${esc(v.name)}</h1><div class="row-wrap mt-16 gap-8">${v.verified ? `<span class="tag tag-violet">${ic('shield')}Verified venue</span>` : ''}<span class="tag">${v.indoor ? 'Indoor' : 'Outdoor'}</span>${v.source === 'seed' ? '<span class="tag">Sample venue</span>' : ''}</div></section>
    <div class="detail"><div class="minw-0">
      <div class="facts"><div><span>Price</span><b class="num">${pkr(v.price)}/hr</b>${S.loc ? `<small class="muted d-block mt-2">${fmtKm(distOf(v))}</small>` : ''}</div><div><span>Evenings, 5 PM on</span><b class="num">${pkr(v.peak)}/hr</b></div><div><span>Open, PKT</span><b class="num">${hourLabel(v.open)} to ${hourLabel(v.close)}</b></div></div>
      <div class="dsec"><h2>Location</h2><p>${esc(v.address)}</p>${mapPlate(v.area)}<p class="mt-12"><a class="link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address + ', Pakistan')}" target="_blank" rel="noopener">Open in Google Maps ↗</a></p></div>
      <div class="dsec"><h2>Facilities</h2><div class="fac">${v.facilities.map((x) => `<span class="fs-13_5 p-7-12">${esc(x)}</span>`).join('')}</div></div>
      <div class="dsec"><h2>House rules</h2><ul class="ticks">${v.rules.map((x) => `<li>${ic('check')}${esc(x)}</li>`).join('')}</ul></div>
      <div class="dsec"><h2>Paying</h2><p>Reserve a slot here, then pay ${esc(v.name)} directly${v.payWith ? ` by <b>${esc(v.payWith)}</b>` : ''}. You’ll see their details after you reserve. The venue confirms your payment; fomo never handles the money.</p></div>
      <div class="dsec"><h2>Cancellation</h2><p>${esc(S.boot.refundPolicies.venue)}</p></div>
      <div class="dsec"><h2>Reviews <span class="muted num sub-16">· ${v.rating ? `★ ${v.rating.toFixed(1)} from ${v.reviewCount}` : 'none yet'}</span></h2><p class="muted fs-13_5">Only people with a completed booking can review.</p><div class="stack mt-14">${v.reviews.map(reviewBox).join('')}</div></div>
      <div class="dsec bb-0"><h2>Questions?</h2><p>Message the venue inside fomo. Your number stays private.</p><button class="btn btn-ghost btn-sm" data-act="msg-venue" data-v="${v.id}">${ic('chat')}Message ${esc(v.name)}</button><div id="msgBox"></div></div>
    </div><div class="panel bare">${bwShell('venue', v.id, false)}</div></div></div>`;
}
