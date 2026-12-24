/* What buttons do. Each data-act="name" in the HTML runs ACT[name]. */
import { EV, FDEF, loadBoot, localSet, plural, S, VEN, VFDEF } from './core/state.js';
import { closeLayer, closeMenu, collapseSearch, expandSearch, openLayer, openSearch, renderFooter, toast, toastErr, toggleMenu } from './components/shell.js';
import { nav, render } from './router.js';
import { withNext } from './views/auth.js';
import { $, $$, esc, nextFrame, reduceMotion, uid, wait } from './core/util.js';
import { ic, wordmark } from './core/icons.js';
import { askLocation, crewById, isRequested, isSaved, locLabel, nearestArea, openAreaPicker, setLoc } from './core/nearby.js';
import { API } from './core/api.js';
import { cityName, dayStart, fLong, fTime, hourLabel, ymd } from './core/time.js';
import { homeGridHTML } from './views/home.js';
import { refreshResults, syncDiscoverUrl } from './views/discover.js';
import { ensureAv, renderBW } from './components/booking-widget.js';
import { alertBox, field } from './components/cards.js';
import { crewList, crewResults } from './views/crews.js';
import { previewCard } from './views/host.js';

function requireSession(after) { if (S.me) return true; toast('Sign in first. It takes a minute.', 'lock'); nav(withNext('/signup', after)); return false; }
export function setErr(input, text) {
  if (!input || !input.id) return;
  input.setAttribute('aria-invalid', text ? 'true' : 'false');
  const m = $('#' + input.id + '-msg');
  if (m) { m.className = text ? 'ferr' : 'fhint'; m.textContent = text || m.getAttribute('data-hint') || ''; }
  input.setAttribute('aria-describedby', input.id + '-msg');
}
/** Shows field errors next to the matching inputs, or in the form's general error box. Returns true if any were shown. */
export function applyFieldErrors(form, err) {
  if (!err || !err.fields) return false;
  let first = null;
  const box = form.querySelector('[id$="-err"]');
  Object.entries(err.fields).forEach(([name, msg]) => {
    const input = form.elements.namedItem(name);
    const el = input && typeof input.length === 'number' && !input.tagName ? input[0] : input;
    const msgEl = el && el.id ? document.getElementById(el.id + '-msg') : null;
    if (msgEl) setErr(el, msg);
    else if (box) box.insertAdjacentHTML('beforeend', `<div class="ferr">${ic('alert')}${esc(msg)}</div>`);
    if (el && !first) first = el;
  });
  if (first && first.focus) first.focus();
  return true;
}
export function clearFormErrors(form) { $$('[aria-invalid="true"]', form).forEach((i) => setErr(i, '')); $$('[id$="-err"]', form).forEach((b) => { b.innerHTML = ''; }); }
export const F = (form, n) => form.elements.namedItem(n);
export async function busy(btn, fn, label = 'Working…') {
  if (!btn) return fn();
  if (reduceMotion) {
    const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${label}`;
    try { return await fn(); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
  }
  // Button to progress: the button pinches into a bar, fills while the request runs, then turns back into the button.
  const bar = document.createElement('span'); bar.className = 'bprog'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
  const sr = document.createElement('span'); sr.className = 'sr'; sr.setAttribute('role', 'status'); sr.textContent = label;
  btn.append(bar, sr); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.classList.add('morph');
  const t0 = performance.now();
  await nextFrame(); btn.classList.add('as-bar');
  try { return await fn(); } finally {
    if (btn.isConnected) {
      const left = 420 - (performance.now() - t0); if (left > 0) await wait(left);
      btn.classList.add('bar-done'); await wait(200);
      btn.classList.remove('as-bar'); await wait(320);
      bar.remove(); sr.remove(); btn.classList.remove('morph', 'bar-done'); btn.disabled = false; btn.removeAttribute('aria-busy');
    }
  }
}
export async function refreshBoot() { await loadBoot(); }

export const ACT = {
  'demo-login': (el) => { const f = el.closest('form'); F(f, 'contact').value = 'demo@fomo.pk'; F(f, 'password').value = 'demo12345'; f.requestSubmit(); },
  'loc-ask': (el) => { closeMenu(); closeLayer(); askLocation(el); },
  'loc-pick': () => { closeMenu(); openAreaPicker(); },
  'loc-area': (el) => {
    const ll = S.boot.areaPoints[el.dataset.city][el.dataset.area];
    setLoc({ lat: ll[0], lng: ll[1], label: `near ${el.dataset.area}`, ts: Date.now(), picked: true });
    closeLayer(); toast(`Showing plans near ${el.dataset.area} first`, 'pin'); render({ scroll: false });
  },
  'loc-off': () => { closeMenu(); setLoc(null); localSet('loc', null); toast('Near me is off', 'pin'); render({ scroll: false }); },
  'loc-menu': (el) => toggleMenu(el, `<p class="eyebrow p-8-12-4">${S.loc.live ? 'Following your location · near' : 'Sorting by distance from'} <b>${esc(locLabel())}</b></p><button role="menuitem" data-act="loc-ask">Update to my current location</button><button role="menuitem" data-act="loc-pick">Choose an area instead</button><a role="menuitem" href="/discover?sort=near">See all plans by distance</a><hr><button role="menuitem" data-act="loc-off">Turn off near me</button>`),
  'loc-menu-inline': () => openAreaPicker(),
  copy: async (el) => {
    try { await navigator.clipboard.writeText(el.dataset.text); const old = el.textContent; el.textContent = 'Copied'; setTimeout(() => { if (el.isConnected) el.textContent = old; }, 1400); } catch (e) { toast('Couldn’t copy. Select it and copy by hand.', 'alert'); }
  },
  'pay-toggle': (el) => { S.payOpen = S.payOpen === el.dataset.ref ? null : el.dataset.ref; render({ scroll: false }); },
  'host-decide': async (el) => {
    const a = el.dataset.a;
    if (a === 'release' && !el.dataset.sure) { el.dataset.sure = '1'; el.textContent = 'Tap again to release'; el.classList.add('btn-danger'); return; }
    await busy(el, async () => {
      try {
        await API.post(`/api/host/bookings/${encodeURIComponent(el.dataset.ref)}/decision`, { action: a });
        toast(a === 'confirm' ? 'Payment confirmed. The guest can see it.' : a === 'not_received' ? 'The guest was asked to check their payment.' : 'Spot released', 'check');
        S.av = {}; await refreshBoot().catch(() => {}); render({ scroll: false });
      } catch (err) { toastErr(err); }
    }, '…');
  },
  'hc-pin': (el) => {
    if (!('geolocation' in navigator)) { toast('This browser can’t share a location.', 'alert'); return; }
    const f = el.closest('form'); el.disabled = true;
    navigator.geolocation.getCurrentPosition((pos) => {
      const lat = +pos.coords.latitude.toFixed(5), lng = +pos.coords.longitude.toFixed(5);
      F(f, 'lat').value = lat; F(f, 'lng').value = lng; el.disabled = false;
      const area = nearestArea({ lat, lng });
      $('#hc-pin-msg').innerHTML = `Pinned${area ? ` near <b>${esc(area)}</b>` : ''} (${lat}, ${lng}). <button type="button" class="link" data-act="hc-unpin">Remove pin</button>`;
      if (area && !F(f, 'area').value) { F(f, 'area').value = area; updatePreview(); }
    }, () => { el.disabled = false; toast('Couldn’t get your location. The area you type is used instead.', 'pin'); }, { timeout: 12000 });
  },
  'hc-unpin': (el) => { const f = el.closest('form'); F(f, 'lat').value = ''; F(f, 'lng').value = ''; $('#hc-pin-msg').textContent = 'Optional. Without a pin, “near me” uses the area you typed.'; },
  'search-open': (el) => { if (el && el.closest('.sx') && window.innerWidth >= 760) expandSearch(); else openSearch(); },
  'search-collapse': () => collapseSearch(true),
  'layer-close': () => closeLayer(),
  'ov-term': (el) => { const i = (el.closest('.sx') && $('#sxq')) || $('#ovq'); i.value = el.dataset.term; i.dispatchEvent(new Event('input')); i.focus(); },
  retry: () => render(),
  reload: () => location.reload(),
  'city-menu': (el) => toggleMenu(el, S.boot.cities.map((c) => `<button role="menuitem" data-act="set-city" data-city="${c.id}"${c.live ? '' : ' disabled'}><span class="${S.city === c.id ? 'sel' : ''}">${esc(c.name)}</span><span class="muted fs-12">${c.live ? (S.city === c.id ? 'Selected' : '') : 'Coming soon'}</span></button>`).join('')),
  'set-city': (el) => { S.city = el.dataset.city; localSet('city', S.city); S.vf.city = S.city; closeMenu(); toast(`Showing ${cityName(S.city)} first`, 'pin'); renderFooter(); render({ scroll: false }); },
  'profile-menu': (el) => toggleMenu(el, `<a role="menuitem" href="/account">Profile</a><a role="menuitem" href="/account/bookings">My plans</a><a role="menuitem" href="/account/saved">Saved</a><a role="menuitem" href="/account/crews">My crews</a><hr><a role="menuitem" href="/host">Your hosting</a><a role="menuitem" href="/host/guests">Guests and payments</a><a role="menuitem" href="/host/create">List an event</a>${S.me && S.me.role === 'admin' ? '<hr><a role="menuitem" href="/admin">Admin console</a>' : ''}<a role="menuitem" href="/account/settings">Settings</a><button role="menuitem" data-act="logout">Sign out</button>`),
  'menu-open': () => {
    openLayer(`<div class="sheet-panel"><div class="row-wrap jc-between mb-16">${wordmark()}<button class="icon-btn" data-act="layer-close" aria-label="Close menu">${ic('x')}</button></div>
      ${[['/discover', 'Explore'], ['/events', 'Events'], ['/crews', 'Crews'], ['/venues', 'Venues'], ['/account/bookings', 'My plans']].map(([h, l]) => `<a class="big" href="${h}">${l}</a>`).join('')}
      <div class="stack mt-22 gap-10"><a class="btn btn-primary" href="/host/create">${ic('plus')}List your event</a><button class="btn btn-ghost" data-act="${S.loc ? 'loc-pick' : 'loc-ask'}">${ic('pin')}${S.loc ? 'Near ' + esc(locLabel()) + ' · change' : 'Show plans near me'}</button>${S.me ? '<a class="btn btn-ghost" href="/account">Your account</a><a class="btn btn-ghost" href="/host">Your hosting</a>' : '<a class="btn btn-ink" href="/signup">Sign up</a><a class="btn btn-ghost" href="/login">Log in</a>'}
      <p class="eyebrow mt-14">City</p><div class="row-wrap">${S.boot.cities.map((c) => `<button class="chip" ${c.live ? `data-act="set-city" data-city="${c.id}" aria-pressed="${S.city === c.id}"` : 'disabled'}>${esc(c.name)}${c.live ? '' : ' · soon'}</button>`).join('')}</div></div></div>`, 'sheet');
    const first = $('#layer .sheet-panel button'); if (first) first.focus();
  },
  save: async (el, e) => {
    e.preventDefault(); e.stopPropagation();
    const id = el.dataset.id;
    if (!requireSession(location.pathname)) return;
    const on = !isSaved(id);
    try {
      const d = on ? await API.put(`/api/me/saved/${id}`) : await API.del(`/api/me/saved/${id}`);
      S.me.saved = d.saved;
      $$(`.save[data-id="${id}"]`).forEach((b) => { b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Remove from saved' : 'Save for later'); });
      toast(on ? 'Saved to your account' : 'Removed from saved', 'heart');
    } catch (err) { toastErr(err); }
  },
  'home-cat': (el) => { S.homeCat = el.dataset.cat; $$('[data-act="home-cat"]').forEach((b) => b.setAttribute('aria-pressed', b === el)); $('#homeGrid').innerHTML = homeGridHTML(S.boot.events.filter((e) => S.homeCat === 'all' || e.cat === S.homeCat).slice(0, 8)); },
  'f-cat': (el) => { S.f.cat = el.dataset.cat; S.f.limit = FDEF.limit; $$('[data-act="f-cat"]').forEach((b) => b.setAttribute('aria-pressed', b === el)); refreshResults(); },
  'f-view': (el) => { S.f.view = el.dataset.v; refreshResults(); },
  'f-more': () => { S.f.limit += 12; refreshResults(); },
  'f-clear': (el) => { const k = el.dataset.key; S.f[k] = FDEF[k]; syncDiscoverUrl(); rerenderDiscover(); },
  'f-reset': () => { S.f = { ...FDEF }; syncDiscoverUrl(); rerenderDiscover(); },
  'ev-cat': (el) => { S.evCat = el.dataset.cat; render({ scroll: false }); },
  'vf-date': async (el) => { S.vf.off = +el.dataset.off; await ensureAv(S.vf.off).catch(toastErr); render({ scroll: false }); },
  'vf-reset': () => { S.vf = { ...VFDEF }; render({ scroll: false }); },
  'bw-date': async (el) => {
    const sc = el.closest('.bw').dataset.scope, st = S.bw[sc];
    st.off = +el.dataset.off; st.hour = null; st.loading = true; renderBW(sc);
    try { await ensureAv(st.off, true); } catch (err) { toastErr(err); }
    st.loading = false; renderBW(sc);
  },
  'bw-court': (el) => { const sc = el.closest('.bw').dataset.scope; S.bw[sc].court = +el.dataset.ci; S.bw[sc].hour = null; renderBW(sc); },
  'bw-slot': (el) => {
    const sc = el.closest('.bw').dataset.scope;
    if (el.getAttribute('aria-disabled') === 'true') { toast('That slot isn’t available. Pick an open one.', 'alert'); return; }
    const h = +el.dataset.h; S.bw[sc].hour = S.bw[sc].hour === h ? null : h; renderBW(sc);
    const b = $(`#bw-${sc} .slot[data-h="${h}"]`); if (b) b.focus();
  },
  'bw-continue': async (el) => {
    const sc = el.closest('.bw').dataset.scope, st = S.bw[sc], v = VEN[st.venueId];
    if (st.hour == null) return;
    if (!requireSession('/venues/' + v.id)) return;
    await busy(el, async () => {
      try {
        const { hold } = await API.post('/api/holds', { venueId: v.id, court: st.court, date: ymd(dayStart(st.off)), hour: st.hour });
        S.hold = hold;
        S.checkout = { key: 'co_' + uid(), type: 'venue', itemId: v.id, holdId: hold.id, title: `${v.name} · ${hold.courtName}`, place: v.address, whenTs: hold.whenTs, line: `${hourLabel(hold.hour)} to ${hourLabel(hold.hour + 1)}`, qty: 1, subtotal: hold.price, total: hold.total, refund: 'venue', age: 0, step: 1 };
        st.hour = null;
        nav('/checkout');
      } catch (err) {
        toastErr(err);
        if (err.code === 'slot_unavailable') { st.hour = null; await ensureAv(st.off, true).catch(() => {}); renderBW(sc); }
      }
    }, 'Holding your slot…');
  },
  tier: (el) => { const id = el.dataset.ev; S.tierPick = { ev: id, tier: el.value, qty: S.tierPick && S.tierPick.ev === id ? S.tierPick.qty : 1 }; render({ scroll: false }); const r = $('.panel input[name="tier"]:checked'); if (r) r.focus({ preventScroll: true }); },
  qty: (el) => {
    const id = el.dataset.ev, e = EV[id];
    const cur = S.tierPick && S.tierPick.ev === id ? S.tierPick : { ev: id, tier: e.tiers[0].id, qty: 1 };
    cur.qty = Math.max(1, Math.min(Math.min(6, e.left), cur.qty + +el.dataset.d)); S.tierPick = cur;
    const d = el.dataset.d; render({ scroll: false });
    const q = $(`.panel .qty button[data-d="${d}"]`); if (q && !q.disabled) q.focus({ preventScroll: true });
  },
  'get-tickets': (el) => {
    const e = EV[el.dataset.ev];
    if (!requireSession('/events/' + e.id)) return;
    const p = S.tierPick && S.tierPick.ev === e.id ? S.tierPick : { tier: e.tiers[0].id, qty: 1 };
    const t = e.tiers.find((x) => x.id === p.tier) || e.tiers[0];
    if (e.left < p.qty) { toast('Not enough spots left for that many.', 'alert'); return; }
    const sub = t.price * p.qty;
    S.checkout = { key: 'co_' + uid(), type: 'event', itemId: e.id, tierId: t.id, qty: p.qty, title: e.title, place: `${e.place}, ${e.area}`, whenTs: e.ts, line: `${t.name} × ${p.qty}`, subtotal: sub, total: sub, refund: e.refund, age: e.age, step: 1 };
    nav('/checkout');
  },
  share: async (el) => {
    const e = EV[el.dataset.ev];
    const text = `${e.title}, ${fLong.format(e.ts)} at ${fTime.format(e.ts)}, ${e.place}. ${location.origin}/events/${e.id}`;
    try {
      if (navigator.share) { await navigator.share({ title: e.title, text, url: `${location.origin}/events/${e.id}` }); return; }
      await navigator.clipboard.writeText(text); toast('Link copied. Paste it in your group chat.', 'share');
    } catch (err) { if (err && err.name !== 'AbortError') toast('Couldn’t copy. Copy the address bar instead.', 'alert'); }
  },
  'report-open': (el) => {
    if (!requireSession(location.pathname)) return;
    const box = $('#reportBox');
    box.innerHTML = `<form class="box stack mt-14" data-form="report" data-type="${el.dataset.type}" data-id="${esc(el.dataset.id)}" novalidate>${field('rp-reason', 'What’s wrong?', '<textarea id="rp-reason" class="field" name="reason" maxlength="500" placeholder="Wrong age limit, misleading price, unsafe behaviour…"></textarea>')}<div class="row-wrap"><button class="btn btn-ink btn-sm" type="submit">Send report</button></div></form>`;
    $('#rp-reason').focus();
  },
  join: async (el) => {
    const id = el.dataset.crew;
    if (!requireSession('/crews/' + id)) return;
    try {
      const d = await API.post(`/api/crews/${encodeURIComponent(id)}/join`);
      Object.assign(crewById(id), d.crew);
      if (d.requested) {
        if (!S.me.requested.includes(id)) S.me.requested.push(id);
        toast('Request sent. You’re in once the founder approves.', 'users'); render({ scroll: false }); return;
      }
      if (!S.me.joined.includes(id)) S.me.joined.push(id);
      toast('You’re in. Meet your new weekend crew.', 'users');
      if (S.route.name === 'crew') { S.chat[id] = (await API.get(`/api/crews/${encodeURIComponent(id)}/messages`)).messages; }
      render({ scroll: false });
    } catch (err) { toastErr(err); }
  },
  leave: async (el) => {
    const id = el.dataset.crew;
    try {
      const d = await API.post(`/api/crews/${encodeURIComponent(id)}/leave`);
      const asked = isRequested(id);
      S.me.joined = S.me.joined.filter((x) => x !== id); S.me.requested = S.me.requested.filter((x) => x !== id); Object.assign(crewById(id), d.crew); delete S.chat[id];
      toast(asked ? 'Request withdrawn' : 'You left the crew', 'logout'); render({ scroll: false });
    } catch (err) { toastErr(err); }
  },
  'req-decide': async (el) => {
    const id = el.dataset.crew;
    await busy(el, async () => {
      try {
        const d = await API.post(`/api/crews/${encodeURIComponent(id)}/requests/${encodeURIComponent(el.dataset.id)}`, { decision: el.dataset.d });
        Object.assign(crewById(id), d.crew); toast(d.decision === 'approve' ? 'They’re in the crew now' : 'Request declined', 'users');
      } catch (err) { toastErr(err); }
      render({ scroll: false });
    }, '…');
  },
  'msg-venue': (el) => {
    if (!requireSession('/venues/' + el.dataset.v)) return;
    $('#msgBox').innerHTML = `<form class="box stack mt-14" data-form="venue-msg" data-venue="${el.dataset.v}" novalidate>${field('vmsg', 'Your question', '<textarea id="vmsg" class="field" name="text" maxlength="500" placeholder="Do you rent rackets for beginners?"></textarea>')}<div class="row-wrap"><button class="btn btn-primary btn-sm" type="submit">Send</button></div></form>`;
    $('#vmsg').focus();
  },
  'co-next': () => { S.checkout.step = 2; render(); },
  'co-back': () => { S.checkout.step = Math.max(1, S.checkout.step - 1); S.checkout.error = null; render(); },
  'co-cancel': async () => {
    const co = S.checkout; if (!co) return;
    const to = co.type === 'venue' ? '/venues/' + co.itemId : '/events/' + co.itemId;
    if (co.holdId) { await API.del('/api/holds/' + co.holdId).catch(() => {}); S.av = {}; }
    S.checkout = null; S.hold = null; toast('Checkout cancelled. Nothing was charged.', 'x'); nav(to);
  },
  'otp-back': () => { S.otp = null; render(); },
  logout: async () => { closeMenu(); try { await API.post('/api/auth/logout'); } catch (e) { /* signed out anyway */ } S.me = null; S.bookings = null; S.chat = {}; await refreshBoot().catch(() => {}); toast('Signed out', 'logout'); nav('/'); },
  go: (el) => nav(el.dataset.to),
  'ev-ask': (el) => {
    const e = S.hostEvents.find((x) => x.id === el.dataset.id), row = $('#ev-' + CSS.escape(e.id));
    row.innerHTML = `<div class="stack confirm-box"><span>${e.taken && e.ts > Date.now() ? `<b>${plural(e.taken, 'spot')} booked.</b> Those bookings are cancelled, and you return any money you received.` : 'Takes the listing down for good.'}</span><div class="row-wrap"><button class="btn btn-sm btn-danger hold" data-act="ev-yes" data-id="${esc(e.id)}" data-hold="1000" aria-label="Press and hold to remove ${esc(e.title)}">Hold to remove</button><button class="btn btn-ghost btn-sm" data-act="cx-no">Keep it</button></div></div>`;
    $('button', row).focus();
  },
  'ev-yes': async (el) => {
    await busy(el, async () => {
      try {
        const d = await API.del('/api/host/events/' + encodeURIComponent(el.dataset.id));
        await refreshBoot(); toast(d.cancelled ? `Listing removed, ${plural(d.cancelled, 'booking')} cancelled` : 'Listing removed', 'trash'); render({ scroll: false });
      } catch (err) { toastErr(err); }
    }, 'Removing…');
  },
  'del-ask': () => { $('#delZone').innerHTML = alertBox('err', 'alert', `This permanently deletes your fomo account. It can’t be undone. <span id="holdHint">Press and hold the button to confirm. Let go early and nothing happens.</span><div class="row-wrap mt-12"><button class="btn btn-sm btn-danger hold" data-act="del-yes" data-hold="1400" aria-describedby="holdHint">Hold to delete</button><button class="btn btn-ghost btn-sm" data-act="del-no">Keep it</button></div>`); },
  'del-no': () => render({ scroll: false }),
  'del-yes': async (el) => { await busy(el, async () => { try { await API.del('/api/me'); S.me = null; S.bookings = null; await refreshBoot(); toast('Your account was deleted', 'trash'); nav('/'); } catch (err) { toastErr(err); } }, 'Deleting…'); },
  'rv-ask': (el) => {
    const ref = el.dataset.ref, id = `rvt-${ref}`;
    $('#rv-' + CSS.escape(ref)).innerHTML = `<form class="stack dash-top mt-14" data-form="review" data-ref="${esc(ref)}" novalidate>${field(`rvr-${ref}`, 'Your rating', `<select id="rvr-${esc(ref)}" class="field w-auto" name="rating">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${'★'.repeat(n)} ${n} out of 5</option>`).join('')}</select>`)}${field(id, 'How was it?', `<textarea id="${esc(id)}" class="field" name="text" maxlength="400" placeholder="What was good, and what should others know?"></textarea>`, '', 'Shown with your first name.')}<div><button class="btn btn-primary btn-sm" type="submit">Post review</button></div></form>`;
    $('#' + CSS.escape(id)).focus();
  },
  'cx-ask': (el) => {
    const ref = el.dataset.ref, b = (S.bookings || []).find((x) => x.ref === ref);
    const r = b.refundPreview || { text: 'Refund under the listing’s rule' };
    $('#cx-' + CSS.escape(ref)).innerHTML = `<div class="stack gap-8 maxw-250"><span class="fs-13">${esc(r.text)}.</span><div class="row-wrap gap-6"><button class="btn btn-sm btn-danger hold" data-act="cx-yes" data-ref="${esc(ref)}" data-hold="1000" aria-label="Press and hold to cancel this booking">Hold to cancel</button><button class="btn btn-ghost btn-sm" data-act="cx-no">Keep it</button></div></div>`;
  },
  'cx-no': () => render({ scroll: false }),
  'cx-yes': async (el) => {
    await busy(el, async () => {
      try { await API.post(`/api/bookings/${encodeURIComponent(el.dataset.ref)}/cancel`); S.av = {}; await refreshBoot(); toast('Booking cancelled', 'x'); render({ scroll: false }); } catch (err) { toastErr(err); }
    }, 'Cancelling…');
  },
  adm: async (el) => {
    await busy(el, async () => {
      try {
        await API.post('/api/admin/decisions', { kind: el.dataset.kind, id: el.dataset.id, decision: el.dataset.d });
        if (el.dataset.kind === 'event' || el.dataset.kind === 'crew') await refreshBoot();
        toast('Decision saved and logged', 'check'); render({ scroll: false });
      } catch (err) { toastErr(err); }
    }, '…');
  }
};
export function rerenderDiscover() { if (S.route.name !== 'discover') nav(location.pathname + location.search, { replace: true }); else render({ scroll: false }); }
export function refreshCrews() { const el = $('#crewResults'); if (el) el.innerHTML = crewResults(crewList()); }
export function updatePreview() {
  const f = $('[data-form="host-create"]'); if (!f) return;
  const fs = $('#hc-payfs'); if (fs) fs.classList.toggle('is-hidden', !(+F(f, 'price').value > 0));
  $('#hcPreview').innerHTML = previewCard({ title: F(f, 'title').value, cat: F(f, 'cat').value, area: F(f, 'area').value, date: F(f, 'date').value, time: F(f, 'time').value, price: F(f, 'price').value, age: F(f, 'age').value });
}
