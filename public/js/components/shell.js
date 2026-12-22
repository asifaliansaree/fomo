/* Around every page: top bar, footer, messages, menus and dialogs. */
import { CAT, cityNames, CREWS, plural, popularTerms, S } from '../core/state.js';
import { ic, wordmark } from '../core/icons.js';
import { aura, avatarBg } from './cards.js';
import { $, $$, esc, reduceMotion } from '../core/util.js';
import { cityName, initials, pkr, whenLine } from '../core/time.js';
import { locLabel } from '../core/nearby.js';
import { rankEvents, textMatch } from '../core/search.js';

export function renderNav() {
  const g = S.route.group;
  const links = [['/discover', 'Explore', 'discover'], ['/events', 'Events', 'events'], ['/crews', 'Crews', 'crews'], ['/venues', 'Venues', 'venues']]
    .map(([href, label, grp]) => `<a href="${href}"${g === grp ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const list = `<a class="btn btn-primary btn-sm hide-sm magnet" href="/host/create"><span class="mag">${ic('plus')}List your event</span></a>`;
  const right = S.me
    ? `${list}<div class="rel"><button class="avatar" style="background:${avatarBg(S.me.name)}" data-act="profile-menu" aria-haspopup="true" aria-expanded="false">${esc(initials(S.me.name))}<span class="sr"> · your account</span></button></div>`
    : `${list}<a class="btn btn-ghost btn-sm hide-md" href="/login">Log in</a><a class="btn btn-ink btn-sm hide-sm" href="/signup">Sign up</a>`;
  const near = `<div class="rel"><button class="near-btn${S.loc ? ' on' : ''}" data-act="${S.loc ? 'loc-menu' : 'loc-ask'}" aria-haspopup="${S.loc ? 'true' : 'false'}" aria-expanded="false" title="${S.loc ? 'Sorting by distance from ' + esc(locLabel()) : 'Show plans near me'}">${ic('pin')}<span class="hide-sm">${S.loc ? esc(locLabel()) : 'Near me'}</span></button></div>`;
  $('#nav').innerHTML = `<div class="wrap nav-in"><a class="logo" href="/" aria-label="fomo home">${wordmark()}</a>
    <nav class="nav-links" aria-label="Main" data-glide="nav">${links}</nav>
    <div class="nav-right">${near}<div class="rel hide-md"><button class="city-btn" data-act="city-menu" aria-haspopup="true" aria-expanded="false"><span class="dot" aria-hidden="true"></span><span class="sr">City: </span>${esc(cityName(S.city))}${ic('chev')}</button></div>
    <div class="sx" id="sx"><button class="icon-btn sx-btn" data-act="search-open" aria-label="Search (press /)" aria-expanded="false">${ic('search')}</button></div>${right}
    <button class="icon-btn burger" data-act="menu-open" aria-label="Open menu">${ic('menu')}</button></div></div>`;
  const items = [['/discover', 'Explore', 'compass', 'discover'], ['/crews', 'Crews', 'users', 'crews'], ['/host/create', 'List', 'plus', 'host'], ['/account/bookings', 'My plans', 'ticket', 'bookings'], ['/account', 'Profile', 'user', 'profile']];
  $('#bnav').innerHTML = items.map(([href, label, icon, key]) => {
    const cur = g === key || (key === 'bookings' && S.route.name === 'account' && S.route.id === 'bookings') || (key === 'profile' && S.route.name === 'account' && S.route.id !== 'bookings');
    return `<a href="${href}"${cur ? ' aria-current="page"' : ''}>${ic(icon)}${label}</a>`;
  }).join('');
}
export function renderFooter() {
  $('#footer').innerHTML = `<div class="wrap"><div class="foot-grid"><div class="foot-brand"><a class="logo" href="/" aria-label="fomo home">${wordmark()}</a><p class="muted maxw-38ch m-14-0-0">Your city. Your people. Your next story. Launching in ${esc(cityNames())}.</p>
    <form class="news" data-form="newsletter" novalidate><label for="newsEmail" class="sr">Email for the weekly edit</label><input id="newsEmail" name="email" class="field" type="email" placeholder="you@example.com" autocomplete="email"><button class="btn btn-ink btn-sm" type="submit">Subscribe</button></form><div id="newsMsg" class="fhint" aria-live="polite">One email on Thursdays with the weekend’s best plans.</div></div>
    <div><h2>Explore</h2><ul><li><a href="/discover">Explore</a></li><li><a href="/events">Events</a></li><li><a href="/crews">Crews</a></li><li><a href="/venues">Venues</a></li><li><a href="/collections/under-2000">Under PKR 2,000</a></li></ul></div>
    <div><h2>Host on fomo</h2><ul><li><a href="/host/create">List your event</a></li><li><a href="/host">Your hosting</a></li><li><a href="/host/guests">Guests and payments</a></li><li><a href="/host/venue">List your venue</a></li><li><a href="/crews/new">Start a crew</a></li>${S.me && S.me.role === 'admin' ? '<li><a href="/admin">Admin console</a></li>' : ''}</ul></div>
    <div><h2>Help</h2><ul><li><a href="/safety">How fomo keeps you safer</a></li><li><a href="/safety/refunds">Refunds and cancellations</a></li><li><a href="/safety/rules">What can be listed</a></li><li><a href="/help">FAQ</a></li></ul>
    <h2 class="mt-24">City</h2><div class="row-wrap">${S.boot.cities.map((c) => `<button class="chip" ${c.live ? `data-act="set-city" data-city="${c.id}" aria-pressed="${S.city === c.id}"` : 'disabled title="Coming soon"'}>${esc(c.name)}${c.live ? '' : ' · soon'}</button>`).join('')}</div></div></div>
    <div class="giant" aria-hidden="true">show up.</div>
    <div class="foot-bottom"><span>© ${new Date().getFullYear()} fomo · Times in Pakistan Standard Time · Prices in PKR</span><span>fomo never handles money: guests pay hosts directly</span></div></div>`;
}
export function toast(msg, icon = 'check', kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = ic(icon) + `<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, 3000);
}
export const toastErr = (err) => toast(err && err.message ? err.message : 'Something went wrong.', 'alert', 'err');

export let openMenu = null;
export function closeMenu() {
  if (!openMenu) return null;
  const m = openMenu.menu;
  // Origin-aware close: shrink back into the button that opened it.
  if (reduceMotion || !m.isConnected) m.remove(); else { m.classList.add('out'); m.removeAttribute('role'); setTimeout(() => m.remove(), 150); }
  openMenu.btn.setAttribute('aria-expanded', 'false'); const b = openMenu.btn; openMenu = null; return b;
}
export function toggleMenu(btn, html) {
  const was = openMenu && openMenu.btn === btn; const prev = closeMenu();
  if (was) { if (prev) prev.focus(); return; }
  const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu'); m.innerHTML = html;
  btn.parentNode.appendChild(m); btn.setAttribute('aria-expanded', 'true'); openMenu = { btn, menu: m };
  // Origin-aware open: grow from the centre of the button that was clicked, not from nowhere.
  // Layout offsets (both share the .rel parent), because the menu's rect is already scaled by its entry animation.
  m.style.setProperty('--ox', `${Math.round(btn.offsetLeft + btn.offsetWidth / 2 - m.offsetLeft)}px`);
  m.style.setProperty('--oy', `${Math.round(btn.offsetTop + btn.offsetHeight / 2 - m.offsetTop)}px`);
  const first = $('button:not([disabled]), a', m); if (first) first.focus();
}
let layerReturn = null;
export function openLayer(html, cls) { layerReturn = document.activeElement; $('#layer').innerHTML = `<div class="${cls}" role="dialog" aria-modal="true">${html}</div>`; document.body.style.overflow = 'hidden'; }
export function closeLayer() { const l = $('#layer'); if (!l.innerHTML) return; l.innerHTML = ''; document.body.style.overflow = ''; if (layerReturn && layerReturn.focus) layerReturn.focus(); layerReturn = null; }
export function openSearch() {
  openLayer(`<div class="overlay-in"><div class="row-wrap jc-between mb-8"><p class="eyebrow">Search in English or Roman Urdu</p><button class="icon-btn" data-act="layer-close" aria-label="Close search">${ic('x')}</button></div>
    <form data-form="search-overlay" role="search"><label for="ovq" class="sr">Search events, crews and venues</label><input id="ovq" class="big-input" placeholder="Try padel, qawwali, khel" autocomplete="off"></form><div id="ovres">${searchResultsHTML('')}</div></div>`, 'overlay');
  const i = $('#ovq'); i.focus();
  i.addEventListener('input', () => { $('#ovres').innerHTML = searchResultsHTML(i.value); });
}
function searchResultsHTML(q) {
  q = q.trim();
  if (!q) return `<div class="sr-group"><p class="eyebrow mb-12">Popular right now</p><div class="row-wrap">${popularTerms().map((t) => `<button class="chip" data-act="ov-term" data-term="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  const evs = rankEvents(S.boot.events, q).slice(0, 5);
  const cr = CREWS.filter((c) => textMatch(q, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms])).slice(0, 3);
  const vs = S.boot.venues.filter((v) => textMatch(q, [v.name, v.sport, v.area, cityName(v.city), ...v.facilities])).slice(0, 3);
  let out = '';
  if (evs.length) out += `<div class="sr-group"><p class="eyebrow mb-8">Events</p>${evs.map((e) => `<a class="sr-item" href="/events/${e.id}">${aura(e.cat, e.id, '')}<span><b class="fw-600">${esc(e.title)}</b><br><span class="muted fs-13">${whenLine(e)} · ${esc(e.area)}</span></span></a>`).join('')}</div>`;
  if (cr.length) out += `<div class="sr-group"><p class="eyebrow mb-8">Crews</p>${cr.map((c) => `<a class="sr-item" href="/crews/${c.id}">${aura(c.cat, c.id, '')}<span><b class="fw-600">${esc(c.name)}</b><br><span class="muted fs-13">${plural(c.members, 'member')}</span></span></a>`).join('')}</div>`;
  if (vs.length) out += `<div class="sr-group"><p class="eyebrow mb-8">Venues</p>${vs.map((v) => `<a class="sr-item" href="/venues/${v.id}">${aura('sports', v.id, '')}<span><b class="fw-600">${esc(v.name)}</b><br><span class="muted fs-13">${esc(v.sport)} · ${pkr(v.price)}/hr</span></span></a>`).join('')}</div>`;
  if (!out) return `<div class="sr-group"><p class="h-sm">Nothing matches “${esc(q)}” yet.</p><p class="muted">Try a broader word, or <a class="link" href="/crews/new">start a crew</a> for it.</p></div>`;
  return out + `<div class="sr-group"><a class="btn btn-ghost btn-sm" href="/discover?q=${encodeURIComponent(q)}">See all results for “${esc(q)}” <span class="arr">→</span></a></div>`;
}

/* Search expand: the nav's search icon unrolls into a field, and the magnifier slides aside to the field's left edge. */
export let sxOpen = false;
/** The top bar was drawn again, so its search field is closed. */
export function resetSearch() { sxOpen = false; }
export function expandSearch() {
  const box = $('#sx'); if (!box || sxOpen) { const i = $('#sxq'); if (i) i.focus(); return; }
  sxOpen = true;
  box.insertAdjacentHTML('beforeend', `<form class="sx-field" data-form="search-inline" role="search"><span class="sx-ic" aria-hidden="true">${ic('search')}</span>
    <label for="sxq" class="sr">Search events, crews and venues</label><input id="sxq" placeholder="Try padel, qawwali, khel" autocomplete="off" aria-controls="sxres">
    <button type="button" class="sx-x" data-act="search-collapse" aria-label="Close search">${ic('x')}</button></form><div class="menu sx-res" id="sxres" hidden></div>`);
  $('.sx-btn', box).setAttribute('aria-expanded', 'true');
  const input = $('#sxq'), res = $('#sxres');
  input.addEventListener('input', () => { res.hidden = false; res.innerHTML = searchResultsHTML(input.value); });
  input.addEventListener('focus', () => { res.hidden = false; res.innerHTML = searchResultsHTML(input.value); }, { once: true });
  requestAnimationFrame(() => { box.classList.add('open'); input.focus({ preventScroll: true }); });
}
export function collapseSearch(refocus) {
  const box = $('#sx'); sxOpen = false; if (!box) return;
  box.classList.remove('open');
  const res = $('#sxres'); if (res) res.hidden = true;
  const btn = $('.sx-btn', box); if (btn) { btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus({ preventScroll: true }); }
  setTimeout(() => { if (!sxOpen) $$('.sx-field, .sx-res', box).forEach((x) => x.remove()); }, reduceMotion ? 0 : 420);
}
