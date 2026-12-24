/* The signed-in member’s account and bookings. */
import { CAT, cityNames, CREWS, EV, S } from '../core/state.js';
import { gate } from './auth.js';
import { alertBox, aura, avatarBg, crewCard, eventCard } from '../components/cards.js';
import { ic } from '../core/icons.js';
import { esc } from '../core/util.js';
import { cityName, dayLabel, fDay, fDm, fTime, initials, pkr } from '../core/time.js';
import { locLabel } from '../core/nearby.js';
import { BOOKING_TAG, payBox } from './checkout.js';
import { starsOf } from './home.js';

export function viewAccount(tab) {
  if (!S.me) return gate('Sign in to see your plans', 'Your tickets, saved plans and crews live in your account.', '/account' + (tab && tab !== 'profile' ? '/' + tab : ''));
  const p = S.me, now = Date.now();
  const all = S.bookings || [];
  const live = (b) => ['awaiting_payment', 'payment_sent', 'confirmed'].includes(b.status);
  const upcoming = all.filter((b) => live(b) && b.whenTs > now);
  const history = all.filter((b) => !live(b) || b.whenTs <= now).reverse();
  const toPay = upcoming.filter((b) => b.status === 'awaiting_payment');
  const saved = p.saved.map((id) => EV[id]).filter(Boolean);
  const myCrews = CREWS.filter((c) => p.joined.includes(c.id));
  const tabs = [['profile', 'Profile'], ['bookings', 'My plans'], ['saved', 'Saved'], ['crews', 'Crews'], ['settings', 'Settings']];
  let body = '';
  if (tab === 'bookings') {
    body = `${toPay.length ? alertBox('warn', 'money', `<b>${toPay.length} reservation${toPay.length === 1 ? '' : 's'} waiting for your payment.</b> Pay the host and add the transaction ID, or the spot is released.`) + '<div class="h-16"></div>' : ''}<h2 class="h-sm mb-14">Upcoming</h2>${upcoming.length ? `<div class="stack">${upcoming.map(bookingRow).join('')}</div>` : '<div class="empty"><p class="display">Nothing booked <em>yet.</em></p><p class="muted m-0">Your next plan is closer than you think.</p><a class="btn btn-primary btn-sm" href="/discover">Find a plan</a></div>'}${history.length ? `<h2 class="h-sm m-36-0-14">History</h2><div class="stack">${history.map(bookingRow).join('')}</div>` : ''}`;
  } else if (tab === 'saved') {
    body = saved.length ? `<h2 class="sr">Saved plans</h2><div class="grid-cards">${saved.map((e) => eventCard(e)).join('')}</div>` : '<div class="empty"><p class="display">Nothing <em>saved.</em></p><p class="muted m-0">Tap the heart on any plan to keep it here.</p><a class="btn btn-primary btn-sm" href="/discover">Browse plans</a></div>';
  } else if (tab === 'crews') {
    body = myCrews.length ? `<h2 class="sr">Your crews</h2><div class="grid-cards">${myCrews.map(crewCard).join('')}</div>` : '<div class="empty"><p class="display">No crews <em>yet.</em></p><p class="muted m-0">Meet your new weekend crew.</p><a class="btn btn-primary btn-sm" href="/crews">Find a crew</a></div>';
  } else if (tab === 'settings') {
    const row = (k, t, d) => `<div class="setrow"><span><b>${t}</b><br><span class="muted fs-13_5">${d}</span></span><label class="toggle"><input type="checkbox" data-act="pref" data-k="${k}"${p.prefs[k] ? ' checked' : ''} aria-label="${t}"><i></i></label></div>`;
    body = `<div class="box">${row('publicProfile', 'Public profile', 'Hosts and crew members can see your name, interests and crews.')}${row('showAttendance', 'Show me on “who’s going”', 'Off: you’re counted, but your initial isn’t shown.')}${row('reminders', 'Reminders', 'A message 24 hours before each plan, to the email or number you signed up with.')}
      <div class="setrow bb-0"><span><b>Sign out</b></span><button class="btn btn-ghost btn-sm" data-act="logout">${ic('logout')}Sign out</button></div></div>
      <div class="box mt-16 b-danger"><b>Delete my account</b><p class="muted fs-14 m-6-0-14">Deletes your account and saved plans, removes you from crews, and cancels upcoming bookings under their refund rules. Past bookings stay with the organizer, without your name.</p><div id="delZone"><button class="btn btn-ghost btn-sm c-red" data-act="del-ask">${ic('trash')}Delete my account</button></div></div>`;
  } else {
    body = `<div class="box stack"><div class="row-wrap gap-18"><span class="big-av w-76 h-76 fs-26" style="background:${avatarBg(p.name)}">${esc(initials(p.name))}</span><div><b class="display h-md fs-30">${esc(p.name)}</b><div class="row-wrap gap-12 mt-6"><span class="vbadge">${ic('check')}${p.emailVerified ? 'Email' : 'Mobile'} verified</span>${p.idVerified ? `<span class="vbadge">${ic('shield')}ID verified</span>` : `<span class="vbadge pending">${ic('shieldQ')}ID not verified</span>`}</div><span class="muted fs-13_5">${esc(cityName(p.city))} · joined ${fDm.format(p.createdAt)}${p.role === 'admin' ? ' · trust team' : ''}</span></div></div>
      <div><p class="eyebrow mb-10">Interests</p><div class="row-wrap">${p.interests.map((i) => `<span class="chip cur-default">${ic(i)}${esc(CAT[i] ? CAT[i].short : i)}</span>`).join('')}</div></div>
      <div class="kpis cols-3"><div class="kpi"><span>Upcoming</span><b class="num">${upcoming.length}</b></div><div class="kpi"><span>Crews</span><b class="num">${myCrews.length}</b></div><div class="kpi"><span>Saved</span><b class="num">${saved.length}</b></div></div></div>
      <div class="split2 mt-16"><a class="box dual" href="/discover"><span class="dual-ic">${ic('ticket')}</span><span><b class="h-sm">Join a plan</b><br><span class="muted fs-14">Events, crews and courts${S.loc ? ' near ' + esc(locLabel()) : ' in ' + esc(cityNames())}.</span></span><span class="arr">→</span></a><a class="box dual" href="/host"><span class="dual-ic">${ic('plus')}</span><span><b class="h-sm">Host a plan</b><br><span class="muted fs-14">List an event, take RSVPs or payments to your own account.</span></span><span class="arr">→</span></a></div>
      ${upcoming[0] ? `<h2 class="h-sm m-30-0-14">Next up</h2>${bookingRow(upcoming[0])}` : ''}
      <h2 class="h-sm m-30-0-6">Picked for your interests</h2><p class="muted m-0-0-16 fs-13_5">Based only on the interests you chose, soonest first.</p><div class="grid-cards">${S.boot.events.filter((e) => p.interests.includes(e.cat)).slice(0, 4).map((e) => eventCard(e)).join('')}</div>`;
  }
  return `<div class="wrap page-top"><p class="eyebrow mb-10">Your account</p><h1 class="display h-xl">Hi, <em>${esc(p.name.split(' ')[0])}.</em></h1><div class="tabs m-26-0-28" role="tablist" data-glide="acct">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="go" data-to="/account${k === 'profile' ? '' : '/' + k}">${l}</button>`).join('')}</div><div class="pb-90">${body}</div></div>`;
}
function bookingRow(b) {
  const now = Date.now();
  const cancellable = ['awaiting_payment', 'payment_sent', 'confirmed'].includes(b.status) && b.whenTs > now;
  const cat = b.type === 'venue' ? 'sports' : (EV[b.itemId] ? EV[b.itemId].cat : 'community');
  let [tc, tl] = BOOKING_TAG[b.status] || ['tag', b.status];
  if (b.status === 'confirmed' && b.whenTs <= now) { tc = 'tag-ink'; tl = 'Attended'; }
  const open = S.payOpen === b.ref;
  const payBtn = b.status === 'awaiting_payment' ? `<button class="btn btn-primary btn-sm" data-act="pay-toggle" data-ref="${esc(b.ref)}" aria-expanded="${open}">${open ? 'Hide details' : 'Pay the host'}</button>` : '';
  return `<div class="box brow"><div class="brow-main"><div class="art art-43">${aura(cat, b.ref, '')}</div><div class="minw-0"><div class="row-wrap gap-8"><span class="tag ${tc}">${esc(tl)}</span><span class="mono muted">${esc(b.ref)}</span></div><b class="d-block mt-6">${esc(b.title)}</b><span class="muted fs-13_5">${fDay.format(b.whenTs)} · ${fTime.format(b.whenTs)} · ${esc(b.line)} · ${b.total ? pkr(b.total) : 'Free'}${b.hostName && b.total ? ` · pay ${esc(b.hostName)}` : ''}</span>
    ${b.status === 'awaiting_payment' && b.payBy ? `<br><span class="fs-13 c-amber">Pay by ${esc(dayLabel(b.payBy))}, ${fTime.format(b.payBy)} or the spot is released</span>` : ''}
    ${b.status === 'payment_sent' && b.payment ? `<br><span class="fs-13 c-violet">Transaction ${esc(b.payment.txnId)} sent · waiting for the host to confirm</span>` : ''}
    ${b.hostNote && b.status !== 'awaiting_payment' ? `<br><span class="fs-13 c-muted">${esc(b.hostNote)}</span>` : ''}
    ${b.refundNote ? `<br><span class="fs-13 c-violet">${esc(b.refundNote)}</span>` : ''}</div>
    <div id="cx-${esc(b.ref)}" class="row-wrap gap-6 jc-end">${payBtn}${cancellable ? `<button class="btn btn-ghost btn-sm" data-act="cx-ask" data-ref="${esc(b.ref)}">Cancel</button>` : ''}${b.status === 'confirmed' && b.whenTs <= now ? (b.reviewed ? starsOf(b.reviewed) : `<button class="btn btn-ghost btn-sm" data-act="rv-ask" data-ref="${esc(b.ref)}">Leave a review</button>`) : ''}</div></div><div id="rv-${esc(b.ref)}"></div>
    ${open ? `<div class="mt-14">${payBox(b)}</div>` : ''}</div>`;
}
