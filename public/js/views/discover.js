/* Explore, Events and the event page. */
import { CAT, cityNames, cityPairs, CREWS, EV, FDEF, plural, S } from '../core/state.js';
import { colById, filterEvents, textMatch, tokens } from '../core/search.js';
import { $, esc } from '../core/util.js';
import { ic } from '../core/icons.js';
import { cityName, fLong, fTime, host, initials, pkr, whenLine } from '../core/time.js';
import { alertBox, aura, avatarBg, eventCard, faces, mapPlate, priceLabel, saveBtn, spotsLabel, vbadge } from '../components/cards.js';
import { syncGlides } from '../components/motion.js';
import { parse, setLastPath } from '../router.js';
import { view404 } from './info.js';
import { distOf, fmtKm, locLabel } from '../core/nearby.js';
import { reviewBox } from './home.js';

export function viewDiscover(title) {
  const f = S.f, col = f.col ? colById(f.col) : null;
  let areas = [];
  S.boot.cities.forEach((c) => { if (c.live && (f.city === 'all' || f.city === c.id)) areas = areas.concat(S.boot.areas[c.id] || []); });
  const heading = title || (col ? col.title : 'What’s <em>on.</em>');
  return `<div class="wrap page-top"><p class="eyebrow mb-10">${col ? '<a class="link" href="/">The weekend edit</a> · collection' : `Explore · ${plural(S.boot.events.length, 'plan')} coming up`}</p><h1 class="display h-xl">${col ? esc(heading) : heading}</h1><p class="lede mt-14">${col ? esc(col.caption) : 'Search in English or Roman Urdu. Every filter updates the list straight away, and the link keeps your filters.'}</p></div>
    <div class="filterbar mt-26"><div class="wrap"><form class="fb-row fb-6" data-form="filters" role="search" aria-label="Filter events">
      <div class="q qwrap">${ic('search')}<label for="fq" class="sr">Search</label><input id="fq" class="field" data-filter="q" placeholder="Search: padel, qawwali, khel, workshop" value="${esc(f.q)}" autocomplete="off"></div>
      ${sel('fcity', 'city', 'City', cityPairs(), f.city)}
      ${sel('fwhen', 'when', 'When', [['any', 'Any date'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'This weekend'], ['week', 'Next 7 days']], f.when)}
      ${sel('fprice', 'price', 'Price', [['any', 'Any price'], ['free', 'Free'], ['paid', 'Paid'], ['u2000', 'Up to PKR 2,000']], f.price)}
      ${sel('farea', 'area', 'Area', [['all', 'All areas']].concat(areas.map((a) => [a, a])), f.area)}
      ${sel('fdist', 'dist', 'Distance', [['any', S.loc ? 'Any distance' : 'Near me…'], ['3', 'Within 3 km'], ['5', 'Within 5 km'], ['10', 'Within 10 km'], ['20', 'Within 20 km']], f.dist)}
    </form><div class="cat-scroll mt-10" role="group" aria-label="Category">${[['all', 'All']].concat(S.boot.categories.map((c) => [c.id, c.short])).map(([id, label]) => `<button class="chip" data-act="f-cat" data-cat="${id}" aria-pressed="${f.cat === id}">${ic(id)}${esc(label)}</button>`).join('')}</div></div></div>
    <div class="wrap pb-90"><div id="results">${resultsHTML()}</div></div>`;
}
const sel = (id, key, label, opts, val) => `<div><label for="${id}" class="sr">${label}</label><select id="${id}" class="field" data-filter="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
function resultsHTML() {
  const f = S.f, list = filterEvents(f), shown = list.slice(0, f.limit);
  const chips = [];
  if (f.q) chips.push(['q', `“${f.q}”`]);
  if (f.cat !== 'all') chips.push(['cat', CAT[f.cat].short]);
  if (f.city !== 'all') chips.push(['city', cityName(f.city)]);
  if (f.when !== 'any') chips.push(['when', { today: 'Today', tomorrow: 'Tomorrow', weekend: 'This weekend', week: 'Next 7 days' }[f.when]]);
  if (f.price !== 'any') chips.push(['price', { free: 'Free', paid: 'Paid', u2000: 'Up to PKR 2,000' }[f.price]]);
  if (f.area !== 'all') chips.push(['area', f.area]);
  if (f.dist !== 'any' && S.loc) chips.push(['dist', `Within ${f.dist} km`]);
  if (f.col && colById(f.col)) chips.push(['col', colById(f.col).title]);
  let extra = '';
  if (tokens(f.q).length) {
    const cr = CREWS.filter((c) => textMatch(f.q, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms])).slice(0, 2);
    const vs = S.boot.venues.filter((v) => textMatch(f.q, [v.name, v.sport, v.area, ...v.facilities])).slice(0, 2);
    if (cr.length || vs.length) extra = `<div class="split2 mb-26">${cr.map((c) => `<a class="hostcard" href="/crews/${c.id}">${aura(c.cat, c.id, '', 'aura-thumb')}<span><span class="eyebrow">Crew</span><br><b>${esc(c.name)}</b> <span class="muted">· ${plural(c.members, 'member')}</span></span></a>`).join('')}${vs.map((v) => `<a class="hostcard" href="/venues/${v.id}">${aura('sports', v.id, '', 'aura-thumb')}<span><span class="eyebrow">Venue</span><br><b>${esc(v.name)}</b> <span class="muted">· ${esc(v.sport)}, ${pkr(v.price)}/hr</span></span></a>`).join('')}</div>`;
  }
  const head = `<div class="results-head"><div class="stack gap-10"><h2 class="h-sm num" aria-live="polite">${list.length} plan${list.length === 1 ? '' : 's'}</h2>${chips.length ? `<div class="active-filters">${chips.map(([k, l]) => `<button data-act="f-clear" data-key="${k}" aria-label="Remove filter ${esc(l)}">${esc(l)}${ic('x')}</button>`).join('')}<button class="b-dashed" data-act="f-reset">Clear all</button></div>` : ''}</div>
    <div class="row-wrap"><label for="fsort" class="sr">Sort</label><select id="fsort" class="field minh-42 w-auto" data-filter="sort"><option value="relevance"${f.sort === 'relevance' ? ' selected' : ''}>Best match</option><option value="near"${f.sort === 'near' ? ' selected' : ''}>Nearest to me</option><option value="date"${f.sort === 'date' ? ' selected' : ''}>Soonest</option><option value="price"${f.sort === 'price' ? ' selected' : ''}>Lowest price</option></select>
    <div class="seg" role="group" aria-label="Layout" data-glide="view"><button data-act="f-view" data-v="grid" aria-pressed="${f.view === 'grid'}" aria-label="Grid view">${ic('grid')}</button><button data-act="f-view" data-v="list" aria-pressed="${f.view === 'list'}" aria-label="List view">${ic('list')}</button></div></div></div>`;
  if (!list.length) return head + extra + '<div class="empty"><p class="display">Nothing here yet. <em>Start something.</em></p><p class="muted m-0 maxw-44ch">No plans match these filters. Widen the dates, clear a filter, or start a crew for it.</p><div class="row-wrap jc-center"><button class="btn btn-primary btn-sm" data-act="f-reset">Clear filters</button><a class="btn btn-ghost btn-sm" href="/crews/new">Start a crew</a></div></div>';
  const body = f.view === 'list' ? `<div>${shown.map((e) => eventCard(e, 'list')).join('')}</div>` : `<div class="grid-cards">${shown.map((e) => eventCard(e)).join('')}</div>`;
  const more = list.length > shown.length ? `<div class="ta-center mt-40"><button class="btn btn-ghost" data-act="f-more">Show more · ${list.length - shown.length} left</button></div>` : '';
  return head + extra + body + more;
}
export function refreshResults() { const r = $('#results'); if (r) r.innerHTML = resultsHTML(); syncDiscoverUrl(); syncGlides(); }
export function syncDiscoverUrl() {
  if (!['discover', 'collection', 'category'].includes(S.route.name)) return;
  const p = new URLSearchParams();
  ['q', 'city', 'when', 'cat', 'price', 'area', 'dist', 'sort'].forEach((k) => { if (S.f[k] && S.f[k] !== FDEF[k]) p.set(k, S.f[k]); });
  if (S.f.col) p.set('col', S.f.col);
  const url = '/discover' + (p.toString() ? '?' + p : '');
  if (location.pathname + location.search !== url) { history.replaceState(null, '', url); setLastPath(url); S.route = parse(); }
}
export function viewEvents() {
  const c = S.evCat;
  const list = S.boot.events.filter((e) => c === 'all' || e.cat === c);
  const featured = S.boot.events.filter((e) => !e.free && e.left > 0).sort((a, b) => b.taken / b.cap - a.taken / a.cap)[0];
  const groups = {};
  list.forEach((e) => { const k = e.off <= 6 ? 'This week' : 'Next week and beyond'; (groups[k] = groups[k] || []).push(e); });
  return `<div class="wrap page-top"><div class="sec-head"><div><p class="eyebrow mb-10">Events · ${esc(cityNames())}</p><h1 class="display h-xl">Every plan, in <em>one place.</em></h1></div><a class="btn btn-ghost" href="/discover">Search and filter <span class="arr">→</span></a></div>
    ${featured ? `<h2 class="eyebrow mb-12"><b>Featured</b> · selling fastest</h2>${eventCard(featured, 'wide')}` : ''}
    <div class="cat-scroll mt-36" role="group" aria-label="Category">${[['all', 'All']].concat(S.boot.categories.map((k) => [k.id, k.short])).map(([id, label]) => `<button class="chip" data-act="ev-cat" data-cat="${id}" aria-pressed="${c === id}">${ic(id)}${esc(label)}</button>`).join('')}</div>
    ${list.length ? Object.keys(groups).map((g) => `<h2 class="display h-md m-40-0-20">${g} <span class="muted num sub-18">· ${groups[g].length}</span></h2><div class="grid-cards">${groups[g].map((e) => eventCard(e)).join('')}</div>`).join('') : '<div class="empty mt-30"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/host/create">Host the first one</a></div>'}
    <div class="h-90"></div></div>`;
}
export function viewEvent(id) {
  const e = EV[id]; if (!e) return view404();
  const h = host(e.host), c = CAT[e.cat], pct = Math.round(e.taken / e.cap * 100);
  const pickd = S.tierPick && S.tierPick.ev === id ? S.tierPick : { tier: e.tiers[0].id, qty: 1 };
  const t = e.tiers.find((x) => x.id === pickd.tier) || e.tiers[0];
  const qty = Math.min(pickd.qty, Math.max(1, e.left));
  const maxQ = Math.min(6, e.left);
  const related = S.boot.events.filter((x) => x.id !== e.id && (x.cat === e.cat || x.host === e.host)).slice(0, 4);
  const crew = CREWS.find((k) => k.events.includes(e.id));
  const mine = !!(S.me && e.ownerId === S.me.id);
  const ld = { '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: new Date(e.ts).toISOString(), endDate: new Date(e.endTs).toISOString(), eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: { '@type': 'Place', name: e.place, address: `${e.area}, ${cityName(e.city)}, Pakistan` }, organizer: { '@type': 'Organization', name: h.name }, offers: e.tiers.map((x) => ({ '@type': 'Offer', name: x.name, price: x.price, priceCurrency: 'PKR', availability: e.left ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut' })) };
  setJsonLd(ld);
  const panel = `<aside class="panel" aria-label="Tickets"><div class="row-wrap jc-between"><p class="h-sm">${e.free ? 'RSVP' : 'Tickets'}</p>${spotsLabel(e)}</div>
    <fieldset class="plain-set"><legend class="sr">Choose a ticket type</legend>${e.tiers.map((x) => `<label class="tier${e.left === 0 ? ' sold' : ''}"><input type="radio" name="tier" value="${x.id}" data-act="tier" data-ev="${e.id}"${x.id === t.id ? ' checked' : ''}${e.left === 0 ? ' disabled' : ''}><span class="flex-1"><span class="row-wrap jc-between"><b>${esc(x.name)}</b><span class="price ${x.price ? 'num' : 'free'}">${x.price ? pkr(x.price) : 'Free'}</span></span>${x.note ? `<span class="muted fs-13">${esc(x.note)}</span>` : ''}</span></label>`).join('')}</fieldset>
    ${e.left > 0 ? `<div class="row-wrap jc-between"><span class="fw-600 fs-14" id="qtyl">${e.free ? 'Spots' : 'Quantity'}</span><div class="qty" role="group" aria-labelledby="qtyl"><button data-act="qty" data-d="-1" data-ev="${e.id}" aria-label="Fewer"${qty <= 1 ? ' disabled' : ''}>−</button><output class="num" aria-live="polite">${qty}</output><button data-act="qty" data-d="1" data-ev="${e.id}" aria-label="More"${qty >= maxQ ? ' disabled' : ''}>+</button></div></div>
      <div class="stack gap-8"><div class="sumrow"><span class="muted">${esc(t.name)} × ${qty}</span><span class="num">${t.price ? pkr(t.price * qty) : 'Free'}</span></div>${t.price ? `<div class="sumrow total"><span>You pay the host</span><span class="num">${pkr(t.price * qty)}</span></div>` : ''}</div>
      ${mine ? alertBox('info', 'info', '<b>This is your event.</b> Share it so people can join. Manage guests and payments in <a class="link" href="/host/guests">Your hosting</a>.') : `<button class="btn btn-primary btn-block magnet" data-act="get-tickets" data-ev="${e.id}"><span class="mag">${e.free ? 'RSVP' : 'Reserve a spot'} <span class="arr">→</span></span></button>`}` : alertBox('warn', 'alert', '<b>Sold out.</b> Save it and check back, spots open up when people cancel.')}
    <div class="stack gap-6"><div class="row-wrap jc-between fs-12_5"><span class="muted num">${e.taken} of ${e.cap} spots taken</span><span class="muted num">${pct}%</span></div><div class="capbar" role="img" aria-label="${pct}% of capacity taken"><i style="width:${pct}%"></i></div></div>
    <div class="row-wrap">${saveBtn(e.id).replace('class="save"', 'class="save line"')}<button class="btn btn-ghost btn-sm" data-act="share" data-ev="${e.id}">${ic('share')}Share</button></div>
    <p class="note">${ic('lock')}${e.free ? 'Free to join. Your spot is confirmed straight away.' : `Reserve now, then pay ${esc(h.name)} directly${e.payWith ? ` by ${esc(e.payWith)}` : ''}. The host confirms your payment. fomo never handles money and charges no fees.`}</p></aside>`;
  return `<div class="wrap"><section class="dhero"><div class="art">${aura(e.cat, e.id + 'hero', e.word)}</div>
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/events">Events</a><span aria-hidden="true">/</span><a href="/categories/${e.cat}">${esc(c.name)}</a></nav>
    <h1 class="display">${esc(e.title)}</h1>
    <div class="row-wrap mt-16 gap-8"><span class="tag tag-ink">${esc(c.short)}</span>${e.age ? `<span class="tag tag-warn">${e.age}+ only</span>` : '<span class="tag">All ages</span>'}${e.licensed ? '<span class="tag tag-violet">Licensed venue</span>' : ''}${e.sample ? '<span class="tag">Sample listing</span>' : ''}</div></section>
    <div class="detail"><div class="minw-0">
      <div class="facts"><div><span>Date</span><b>${fLong.format(e.ts)}</b></div><div><span>Time, PKT</span><b class="num">${fTime.format(e.ts)} to ${fTime.format(e.endTs)}</b></div><div><span>Where</span><b>${esc(e.area)}, ${esc(cityName(e.city))}</b>${S.loc ? `<small class="muted d-block mt-2">${fmtKm(distOf(e)).replace(' away', '')} from ${esc(locLabel())}</small>` : ''}</div></div>
      <div class="dsec"><h2>About</h2><p>${esc(e.desc)}</p></div>
      ${e.expect.length ? `<div class="dsec"><h2>What to expect</h2><ul class="ticks">${e.expect.map((x) => `<li>${ic('check')}${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="dsec"><h2>Where</h2><p>${esc(e.place)}, ${esc(e.area)}, ${esc(cityName(e.city))}</p>${mapPlate(e.area)}<p class="mt-12"><a class="link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place + ', ' + e.area + ', ' + cityName(e.city) + ', Pakistan')}" target="_blank" rel="noopener">Open in Google Maps ↗</a></p></div>
      <div class="dsec"><h2>Your host</h2><div class="hostcard"><span class="big-av" style="background:${avatarBg(h.name)}">${esc(initials(h.name))}</span><div class="flex-1 minw-0"><b class="h-sm">${esc(h.name)}</b><div class="row-wrap gap-12">${vbadge(e.host)}<span class="muted fs-13">${esc(h.kind)} · since ${h.since}</span></div>${h.bio ? `<p class="muted m-8-0-0 fs-14">${esc(h.bio)}</p>` : ''}</div><div class="ta-right"><b class="num price-lg">${h.rating ? h.rating.toFixed(1) : 'New'}</b><br><span class="muted fs-12">${h.rating ? plural(h.reviews, 'review') : 'no reviews yet'}</span></div></div>
        ${h.verified ? '' : `<p class="note mt-12">${ic('info')}This host hasn’t finished identity verification. The listing was reviewed, but the verified badge only appears after the check passes.</p>`}${(h.latest || []).length ? `<div class="stack mt-14">${h.latest.map(reviewBox).join('')}</div>` : ''}${crew ? `<p class="mt-14">Part of <a class="link" href="/crews/${crew.id}">${esc(crew.name)}</a>.</p>` : ''}</div>
      <div class="dsec"><h2>Refunds and cancellations</h2><p>${esc(S.boot.refundPolicies[e.refund])}</p></div>
      <div class="dsec"><h2>Age and safety</h2><ul class="ticks">${e.age ? `<li>${ic('shield')}Ages ${e.age} and up. Bring your CNIC or B-form; it’s checked at the door.</li>` : `<li>${ic('shield')}All ages welcome. Under-16s come with an adult.</li>`}${e.licensed ? `<li>${ic('shield')}${esc(e.permit || 'Venue licence on file')}. No alcohol is served or allowed.</li>` : ''}<li>${ic('chat')}Questions? Ask in the crew chat after you RSVP. Your number stays hidden.</li><li>${ic('flag')}Something wrong with this listing? <button class="link" data-act="report-open" data-type="event" data-id="${e.id}">Report it</button>.</li></ul><div id="reportBox"></div></div>
      <div class="dsec bb-0"><h2>Who’s going</h2><div class="row-wrap">${faces(e.going, 5)}<span class="muted fs-14">${e.taken ? `${e.taken} going. Only people who chose to show their attendance appear here.` : 'Nobody yet. Be the first.'}</span></div></div>
    </div>${panel}</div>
    ${related.length ? `<section class="section-tight bt-line"><h2 class="display h-md mb-24">More like <em>this.</em></h2><div class="grid-cards">${related.map((x) => eventCard(x)).join('')}</div></section>` : ''}
    ${e.left > 0 && !mine ? `<div class="mobile-cta"><span><span class="eyebrow d-block mb-4">${whenLine(e)}</span>${priceLabel(e)}</span><button class="btn btn-primary" data-act="get-tickets" data-ev="${e.id}">${e.free ? 'RSVP' : 'Reserve'}</button></div>` : ''}</div>`;
}
export function setJsonLd(obj) {
  let s = document.getElementById('ld-json');
  if (!obj) { if (s) s.remove(); return; }
  if (!s) { s = document.createElement('script'); s.type = 'application/ld+json'; s.id = 'ld-json'; document.head.appendChild(s); }
  s.textContent = JSON.stringify(obj);
}
