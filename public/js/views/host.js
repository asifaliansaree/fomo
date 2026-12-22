/* Hosting: overview, listings, guests, and the form to list or edit an event. */
import { CAT, cityOpts, CREWS, liveCities, plural, S, sportList, VEN } from '../core/state.js';
import { gate } from './auth.js';
import { esc } from '../core/util.js';
import { dayLabel, dayStart, fDay, fTime, hourLabel, pkr, PKT, whenLine, ymd } from '../core/time.js';
import { ic } from '../core/icons.js';
import { alertBox, aura, field, slotState } from '../components/cards.js';
import { payoutFields, payoutSummary } from '../components/payout.js';

export function viewHost(tab, sub) {
  if (!S.me) return gate('Sign in to host', 'Every fomo account can join plans and host them. Sign in, list your event, and guests pay you directly.', '/host' + (tab && tab !== 'overview' ? '/' + tab : ''));
  const tabs = [['overview', 'Overview'], ['events', 'My listings'], ['guests', 'Guests and payments'], ['create', 'List an event'], ['venue', 'List a venue']];
  const isAdmin = S.me.role === 'admin';
  const editing = tab === 'edit' ? (S.hostEvents || []).find((e) => e.id === sub) : null;
  let body = '';
  if (tab === 'events') {
    const mine = S.hostEvents || [];
    body = (mine.length ? `<div class="tbl-wrap" tabindex="0"><table class="tbl"><thead><tr><th>Event</th><th>Date</th><th>Guests</th><th>Guests pay by</th><th>Status</th><th>Actions</th></tr></thead><tbody>${mine.map((e) => { const pct = e.cap ? Math.round(e.taken / e.cap * 100) : 0; return `<tr><td><b>${e.status === 'published' ? `<a class="td-none" href="/events/${e.id}">${esc(e.title)}</a>` : esc(e.title)}</b><br><span class="muted fs-12_5">${e.free ? 'Free RSVP' : pkr(e.minPrice)} · ${esc(e.area)}</span></td><td class="num">${fDay.format(e.ts)}</td><td><div class="row-wrap nowrap gap-10"><div class="bar-mini flex-1"><i style="width:${pct}%"></i></div><span class="num muted fs-12_5">${e.taken}/${e.cap}</span></div></td><td>${e.free ? '<span class="muted">—</span>' : esc(e.payout ? e.payout.method : 'Missing')}</td><td>${statusTag(e.status)}</td><td><div class="row-wrap row-acts" id="ev-${esc(e.id)}">${e.ts > Date.now() ? `<a class="btn btn-ghost btn-sm" href="/host/edit/${encodeURIComponent(e.id)}" aria-label="Edit ${esc(e.title)}">Edit</a>` : ''}<button class="btn btn-ghost btn-sm" data-act="ev-ask" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.title)}">Remove</button></div></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty"><p class="display">No listings <em>yet.</em></p><p class="muted m-0">Your first event is one form away.</p><a class="btn btn-primary btn-sm" href="/host/create">List an event</a></div>') +
      `<p class="note mt-16">${ic('info')}New listings, and edits to what guests read, are checked by the fomo admin before they go public${isAdmin ? '' : ' (locally: log in as admin@fomo.pk to approve)'}.</p>`;
  } else if (tab === 'guests') {
    const all = S.hostBookings || [];
    const groups = [['payment_sent', 'Check your account and confirm', 'These guests say they’ve paid. Confirm once you see the money.'], ['awaiting_payment', 'Reserved, not paid yet', 'Spots are held for 24 hours, then released automatically.'], ['confirmed', 'Confirmed', ''], ['closed', 'Cancelled, released or expired', '']];
    const inGroup = (g, b) => (g === 'closed' ? ['cancelled', 'declined', 'expired'].includes(b.status) : b.status === g);
    body = (isAdmin ? alertBox('info', 'shield', 'As the admin you also handle payments for the <b>sample listings</b>, which have no owner account. Members’ listings are handled by the members who posted them.') + '<div class="h-16"></div>' : '') +
      (all.length ? groups.map(([g, title, sub]) => { const rows = all.filter((b) => inGroup(g, b)); if (!rows.length) return ''; return `<h2 class="h-sm m-26-0-4">${title} <span class="muted num">· ${rows.length}</span></h2>${sub ? `<p class="muted m-0-0-12 fs-13_5">${sub}</p>` : '<div class="h-10"></div>'}<div class="tbl-wrap" tabindex="0"><table class="tbl"><thead><tr><th>Guest</th><th>Plan</th><th class="num">Amount</th><th>Transaction</th><th>Action</th></tr></thead><tbody>${rows.map(guestRow).join('')}</tbody></table></div>`; }).join('')
        : '<div class="empty"><p class="display">No guests <em>yet.</em></p><p class="muted m-0">When someone reserves a spot on your listing, they show up here.</p><a class="btn btn-primary btn-sm" href="/host/create">List an event</a></div>');
  } else if (tab === 'edit' && !editing) {
    body = '<div class="empty"><p class="display">Listing <em>not found.</em></p><p class="muted">It may have been removed, or it belongs to another account.</p><a class="btn btn-primary btn-sm" href="/host/events">My listings</a></div>';
  } else if (tab === 'create' || tab === 'edit') {
    const d = editing || { title: '', cat: '', city: S.city, area: '', place: '', cap: 30, age: 0, minPrice: 0, desc: '', refund: 'full48', taken: 0 };
    const locked = d.taken > 0 ? ' disabled' : ''; // people booked this time and price; the server enforces it too
    const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('');
    const areas = S.boot.areas[d.city] || S.boot.areas[(liveCities()[0] || {}).id] || [];
    const myCrews = CREWS.filter((c) => c.ownerId === S.me.id && c.status === 'published'), forCrew = editing ? d.crewId : new URLSearchParams(location.search).get('crew');
    body = `${editing ? `<h2 class="h-sm">Edit “${esc(d.title)}”</h2>${locked ? alertBox('info', 'info', `<b>${plural(d.taken, 'spot')} booked.</b> The time, price and refund rule are fixed, because people agreed to them. Everything else can change.`) : ''}` : ''}<div class="split2 host-form"><form class="box form-grid" data-form="host-create"${editing ? ` data-edit="${esc(d.id)}"` : ''} novalidate>
      ${field('hc-title', 'Event title', `<input id="hc-title" class="field" name="title" maxlength="70" placeholder="Sunset Sketch Club" value="${esc(d.title)}">`, 'full')}
      ${field('hc-cat', 'Category', `<select id="hc-cat" class="field" name="cat">${opt(S.boot.categories.map((c) => [c.id, esc(c.name)]), d.cat)}</select>`)}
      ${field('hc-city', 'City', `<select id="hc-city" class="field" name="city" data-act-change="hc-city">${cityOpts(d.city)}</select>`)}
      ${field('hc-area', 'Area or sector', `<input id="hc-area" class="field" name="area" maxlength="40" placeholder="F-10 Markaz" list="hc-areas" value="${esc(d.area)}"><datalist id="hc-areas">${areas.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>`)}
      ${field('hc-place', 'Venue or meeting point', `<input id="hc-place" class="field" name="place" maxlength="80" placeholder="Studio Rang" value="${esc(d.place)}">`)}
      <div class="full pin-row"><input type="hidden" name="lat" value="${d.pinned ? d.lat : ''}"><input type="hidden" name="lng" value="${d.pinned ? d.lng : ''}"><button type="button" class="btn btn-ghost btn-sm" data-act="hc-pin">${ic('pin')}Pin exact location (I’m there now)</button><span class="muted fs-13" id="hc-pin-msg">${d.pinned ? 'An exact pin is saved. <button type="button" class="link" data-act="hc-unpin">Remove pin</button>' : 'Optional. Without a pin, “near me” uses the area you typed.'}</span></div>
      ${field('hc-date', 'Date', `<input id="hc-date" class="field" type="date" name="date" min="${ymd(dayStart(1))}" value="${editing ? ymd(d.ts) : ''}"${locked}>`)}
      ${field('hc-time', 'Start time (PKT)', `<input id="hc-time" class="field" type="time" name="time" value="${editing ? new Date(d.ts + PKT).toISOString().slice(11, 16) : '19:00'}"${locked}>`)}
      ${field('hc-hours', 'Duration (hours)', `<input id="hc-hours" class="field num" type="number" name="hours" min="1" max="12" value="${editing ? (d.endTs - d.ts) / 3600e3 : 2}"${locked}>`)}
      ${field('hc-price', 'Price per person (PKR)', `<input id="hc-price" class="field num" type="number" name="price" min="0" step="50" value="${d.minPrice}"${locked}>`, '', '0 makes it a free RSVP.')}
      ${field('hc-cap', 'Capacity', `<input id="hc-cap" class="field num" type="number" name="cap" min="2" max="5000" value="${d.cap}">`)}
      ${field('hc-age', 'Age limit', `<select id="hc-age" class="field" name="age">${opt([[0, 'All ages'], [16, '16+'], [18, '18+ (ID checked)']], d.age)}</select>`)}
      <fieldset class="full payfs${d.minPrice > 0 ? '' : ' is-hidden'}" id="hc-payfs"><legend>How guests pay you</legend><p class="muted m-0-0-12 fs-13_5">fomo doesn’t take payments. Guests who reserve see these details, pay you directly, and send you the transaction ID. You confirm it. No fees.</p><div class="form-grid">${payoutFields('hc', d.payout || S.me.payout)}
        ${field('hc-refund', 'Your refund rule', `<select id="hc-refund" class="field" name="refund"${locked}>${opt([['full48', 'Full refund to 48h, 50% to 24h'], ['full24', 'Full refund to 24h']], d.refund)}</select>`, 'full')}</div></fieldset>
      ${myCrews.length ? field('hc-crew', 'Crew (optional)', `<select id="hc-crew" class="field" name="crewId"><option value="">Not for a crew</option>${myCrews.map((c) => `<option value="${esc(c.id)}"${c.id === forCrew ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`, 'full', 'The plan shows up on your crew’s page.') : ''}
      ${field('hc-desc', 'Description', `<textarea id="hc-desc" class="field" name="desc" maxlength="600" placeholder="What happens, who it’s for, what to bring.">${esc(d.desc)}</textarea>`, 'full', 'At least 40 characters.')}
      ${field('hc-permit', 'Venue licence or NOC', '<input id="hc-permit" class="field" type="file" name="permit" accept=".pdf,.jpg,.jpeg,.png">', 'full', (d.permitFile ? 'A permit is on file; upload only to replace it. ' : '') + 'Needed for Music & Nightlife, 18+ events and anything over 300 people. PDF, JPG or PNG under 2 MB. Stored privately; only the admin can see it.')}
      <label class="check full"><input type="checkbox" name="policy" id="hc-policy"> No alcohol, drugs, gambling or unlicensed night events. I have permission to use this venue.</label><div class="full" id="hc-policy-msg"></div>
      <div class="full stack gap-12"><div id="hc-err" aria-live="polite"></div><div class="row-wrap"><button class="btn btn-primary" type="submit" id="hcBtn">${editing ? 'Save changes' : 'Submit listing'}</button>${editing ? '<a class="btn btn-ghost" href="/host/events">Cancel</a>' : ''}<span class="muted fs-13">${editing ? 'If guests will read something new, the admin checks it again before it is public.' : 'The admin checks it once, then it goes public.'}</span></div></div></form>
      <div class="stick"><h2 class="eyebrow mb-12">Live preview</h2><div id="hcPreview">${previewCard(editing ? { ...d, date: ymd(d.ts), price: d.minPrice, time: new Date(d.ts + PKT).toISOString().slice(11, 16) } : {})}</div></div></div>`;
  } else if (tab === 'venue') {
    let cal = '';
    if (isAdmin && S.boot.venues.length) {
      const v = VEN[S.calVenue] || S.boot.venues[0];
      let grid = `<div class="cal" role="img" aria-label="Seven-day calendar for ${esc(v.courts[0])}"><div></div>${[0, 1, 2, 3, 4, 5, 6].map((o) => `<div class="h">${o === 0 ? 'Today' : fDay.format(dayStart(o) + 12 * 3600e3)}</div>`).join('')}`;
      for (let h = v.open; h < v.close; h++) {
        grid += `<div class="t">${hourLabel(h)}</div>`;
        for (let o = 0; o < 7; o++) { const st = slotState(v, 0, o, h); grid += `<div class="c ${st === 'booked' || st === 'held' || st === 'yours' ? 'b' : st === 'past' ? '' : 'f'}" title="${st}"></div>`; }
      }
      grid += '</div>';
      cal = `<h2 class="h-sm m-32-0-12">Venue calendars <span class="muted">· admin</span></h2><div class="row-wrap mb-12"><label for="calv" class="flabel m-0">Venue</label><select id="calv" class="field w-auto" data-act-change="cal-venue">${S.boot.venues.map((x) => `<option value="${x.id}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div><div class="tbl-wrap p-14" tabindex="0">${grid}</div>`;
    }
    body = `<form class="box form-grid" data-form="venue-request" novalidate><div class="full"><p class="eyebrow mb-6">Own a padel court, futsal pitch or studio?</p><p class="h-sm">List your venue on fomo.</p><p class="muted m-6-0-0 fs-14">We set up your slot calendar with you. Players reserve slots and pay you directly to your own JazzCash, Easypaisa or bank account; you confirm each payment from Guests and payments. No commission.</p></div>
        ${field('vr-name', 'Venue name', '<input id="vr-name" class="field" name="name" maxlength="60">')}${field('vr-phone', 'Contact mobile', '<input id="vr-phone" class="field" type="tel" name="phone" placeholder="0312 3456789">')}
        ${field('vr-sport', 'Sport', `<select id="vr-sport" class="field" name="sport">${sportList().map((x) => `<option>${esc(x)}</option>`).join('')}<option>Other</option></select>`)}${field('vr-area', 'Area', '<input id="vr-area" class="field" name="area" placeholder="G-11 Markaz">')}
        <div class="full stack gap-10"><div id="vr-done" aria-live="polite"></div><div><button class="btn btn-primary" type="submit">Request a call</button></div></div></form>${cal}`;
  } else {
    const o = S.hostOverview || { listings: 0, live: 0, inReview: 0, guests: 0, toConfirm: 0, awaiting: 0, received: 0 };
    const next = (S.hostEvents || []).filter((e) => e.status === 'published' && e.ts > Date.now()).slice(0, 3);
    body = `${o.toConfirm ? alertBox('warn', 'money', `<b>${o.toConfirm} guest${o.toConfirm === 1 ? ' says they have' : 's say they have'} paid you.</b> Check your account and confirm. <a class="link" href="/host/guests">Open guests and payments</a>`) : ''}
      <div class="kpis m-16-0"><div class="kpi"><span>Live listings</span><b class="num">${o.live}</b><em>${o.inReview} in review</em></div><div class="kpi"><span>Guests</span><b class="num">${o.guests}</b><em>reserved or confirmed</em></div><div class="kpi"><span>To confirm</span><b class="num">${o.toConfirm}</b><em>${o.awaiting} not paid yet</em></div><div class="kpi"><span>Received</span><b class="num">${pkr(o.received)}</b><em>straight to your account</em></div></div>
      <div class="split2 cols-main-side">
        <div class="box stack gap-12"><div class="row-wrap jc-between"><b>Coming up</b><a class="btn btn-primary btn-sm" href="/host/create">${ic('plus')}List an event</a></div>${next.length ? next.map((e) => `<a class="hostcard" href="/events/${e.id}">${aura(e.cat, e.id, '', 'aura-thumb')}<span><b>${esc(e.title)}</b><br><span class="muted fs-13">${whenLine(e)} · ${e.taken}/${e.cap} going</span></span></a>`).join('') : `<p class="muted m-0">Nothing live yet. ${o.inReview ? 'Your listing is with the admin for a quick check.' : 'List something small: a run, a book club, a padel social.'}</p>`}</div>
        <form class="box stack gap-12" data-form="payout" novalidate><b>How guests pay you</b><p class="muted m-0 fs-13_5">Shown only to people who reserve one of your paid spots. Used for new listings; you can change it any time.</p><div class="fs-14" id="payoutNow">${payoutSummary(S.me.payout)}</div>
          <details${S.me.payout ? '' : ' open'}><summary class="link cur-pointer fs-14">${S.me.payout ? 'Change details' : 'Add details'}</summary><div class="form-grid mt-12">${payoutFields('po', S.me.payout)}<div class="full" id="po-err" aria-live="polite"></div><div class="full"><button class="btn btn-ink btn-sm" type="submit">Save payment details</button></div></div></details></form></div>`;
  }
  return `<div class="wrap page-top"><div class="sec-head mb-6"><div><p class="eyebrow mb-10">Your hosting · same account you join plans with</p><h1 class="display h-xl">Host something.<br><em>Get paid directly.</em></h1></div><a class="btn btn-ghost" href="/account/bookings">Plans I’m going to</a></div>
    <div class="tabs m-24-0-28" role="tablist" data-glide="host">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k || (tab === 'edit' && k === 'events')}" data-act="go" data-to="/host${k === 'overview' ? '' : '/' + k}">${l}${k === 'guests' && S.hostOverview && S.hostOverview.toConfirm ? ` <span class="badge-n">${S.hostOverview.toConfirm}</span>` : ''}</button>`).join('')}</div><div class="pb-90">${body}</div></div>`;
}
function guestRow(b) {
  const g = b.guest || { name: 'Former member', phone: '', email: '' };
  const act = (a, l, cls) => `<button class="btn btn-sm ${cls}" data-act="host-decide" data-ref="${esc(b.ref)}" data-a="${a}">${l}</button>`;
  let actions = '';
  if (b.status === 'payment_sent') actions = act('confirm', 'Confirm received', 'btn-primary') + act('not_received', 'Not received', 'btn-ghost');
  else if (b.status === 'awaiting_payment') actions = act('confirm', 'Mark as paid', 'btn-ghost') + act('release', 'Release spot', 'btn-ghost');
  else if (b.status === 'confirmed' && b.whenTs > Date.now()) actions = '<span class="tag tag-green">Confirmed</span>';
  else actions = statusTag(b.status);
  return `<tr><td><b>${esc(g.name)}</b><br><span class="muted mono fs-12">${esc(g.phone || '')}</span>${g.email ? `<br><span class="muted fs-12">${esc(g.email)}</span>` : ''}</td><td>${esc(b.title)}<br><span class="muted fs-12_5">${fDay.format(b.whenTs)} · ${esc(b.line)} · <span class="mono">${esc(b.ref)}</span></span></td><td class="num">${b.total ? pkr(b.total) : 'Free'}</td>
    <td>${b.payment ? `<span class="mono">${esc(b.payment.txnId)}</span>${b.payment.from ? `<br><span class="muted fs-12">from ${esc(b.payment.from)}</span>` : ''}` : b.payBy ? `<span class="muted fs-12_5">Due by ${esc(dayLabel(b.payBy))} ${fTime.format(b.payBy)}</span>` : '<span class="muted">—</span>'}</td>
    <td><div class="row-wrap gap-6">${actions}</div></td></tr>`;
}
const STATUS_TAG = { published: ['tag-green', 'Live'], pending: ['tag-warn', 'In review'], rejected: ['tag-red', 'Changes requested'], approved: ['tag-green', 'Approved'], open: ['tag-warn', 'Open'], resolved: ['tag-green', 'Resolved'], dismissed: ['tag', 'Dismissed'], confirmed: ['tag-green', 'Confirmed'], cancelled: ['tag-red', 'Cancelled'], declined: ['tag-red', 'Released'], expired: ['tag', 'Expired unpaid'] };
export const statusTag = (s) => { const [c, l] = STATUS_TAG[s] || ['tag', s]; return `<span class="tag ${c}">${esc(l)}</span>`; };
export function previewCard(d) {
  const cat = d.cat || 'art', price = +d.price || 0;
  const ts = d.date ? Date.parse(d.date + 'T12:00:00+05:00') : null;
  return `<article class="ecard box p-14"><div class="art">${aura(cat, 'preview' + cat, (d.title || 'your event').split(/\s+/)[0].toLowerCase())}</div><div class="over inset-24"><span class="tag tag-glass">${esc(CAT[cat] ? CAT[cat].short : '')}</span>${+d.age ? `<span class="tag tag-glass">${d.age}+</span>` : ''}</div>
    <div class="row1"><h3>${esc(d.title || 'Your event title')}</h3></div><p class="meta">${esc(d.area || 'Area')} · ${ts ? fDay.format(ts) : 'Pick a date'} · ${esc(d.time || '19:00')}</p><div class="foot">${price ? `<span class="price num">${pkr(price)}</span>` : '<span class="price free">Free</span>'}<span class="vbadge pending">${ic('shieldQ')}In review</span></div></article>`;
}
