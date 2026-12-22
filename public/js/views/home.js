/* Home page. */
import { allCities, CAT, cityNames, cityOpts, CREWS, plural, S } from '../core/state.js';
import { distOf, fmtKm, locLabel } from '../core/nearby.js';
import { esc } from '../core/util.js';
import { ic } from '../core/icons.js';
import { aura, avatarBg, crewRow, eventCard, faces, goingText, secHead, vbadge, venueCard } from '../components/cards.js';
import { dayLabel, dayStart, fDm, fTime, fWd, host, initials, pkr, whenLine } from '../core/time.js';
import { bwShell } from '../components/booking-widget.js';
import { colMatch } from '../core/search.js';

export function viewHome() {
  const evs = S.boot.events;
  // Featured: the most booked plans, soonest first when tied, one per category.
  const tiles = evs.filter((e) => e.left > 0).sort((a, b) => b.taken - a.taken || a.ts - b.ts).filter((e, i, l) => l.findIndex((x) => x.cat === e.cat) === i).slice(0, 3);
  const week = evs.filter((e) => e.off <= 6);
  const weekCount = week.length;
  const todayN = week.filter((e) => e.off === 0).length, freeN = week.filter((e) => e.free).length;
  const nearN = S.loc ? week.filter((e) => distOf(e) <= 5).length : 0;
  const topCats = Object.entries(week.reduce((m, e) => { m[e.cat] = (m[e.cat] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const homeList = evs.filter((e) => S.homeCat === 'all' || e.cat === S.homeCat).slice(0, 8);
  const crewsShown = CREWS.filter((c) => c.status === 'published').sort((a, b) => b.members - a.members || b.featured - a.featured).slice(0, 4);
  const bwVenue = (S.bw.home && S.bw.home.venueId) || (S.boot.venues[0] || {}).id;
  const st = S.boot.stats;
  return `<div class="wrap">
    <section class="hero" aria-labelledby="heroTitle"><div>
      <a class="week-pill" href="/discover?when=week">
        <span class="wp-live" aria-hidden="true"><span class="live"></span></span>
        <span class="wp-num num">${weekCount}</span>
        <span class="wp-text"><b>plans this week</b><small>in ${esc(cityNames())} · ${todayN} today · ${freeN} free${S.loc ? ` · ${nearN} within 5 km` : ''}</small></span>
        <span class="wp-go" aria-hidden="true">→</span></a>
      <div class="wp-cats" aria-label="This week by category">${topCats.map(([c, n]) => `<a class="chip" href="/discover?when=week&cat=${c}">${ic(c)}${n} ${esc(CAT[c].short)}</a>`).join('')}</div>
      <h1 class="display" id="heroTitle">Your city. Your people. Your next <em class="grad">story.</em></h1>
      <p class="lede">Padel at sunrise, a pottery class on Saturday, qawwali under the stars. Find what’s on, book your spot, and go with people who are into it too.</p>
      <div class="ctas"><a class="btn btn-primary magnet" href="/discover"><span class="mag">Explore what’s on <span class="arr">→</span></span></a><a class="btn btn-ghost magnet" href="/crews"><span class="mag">Find your crew</span></a></div>
      <div class="proof">${faces([...new Set(CREWS.flatMap((c) => c.faces))], 4)}${plural(st.members, 'member')} · ${plural(CREWS.length, 'crew')} · ${plural(evs.length, 'plan')} coming up</div></div>
      <div class="stack-tiles" aria-label="Featured plans">${tiles.map((e, i) => `<a class="tile t${i + 1}" href="/events/${e.id}">${aura(e.cat, e.id + 'tile', e.word)}<span class="tag tag-glass">${dayLabel(e.ts)} · ${fTime.format(e.ts)}${e.free ? ' · Free' : ''}</span><div class="tb"><span><b>${esc(e.title)}</b><small>${esc(e.area)} · ${e.left <= 10 && e.left > 0 ? `${e.left} spots left` : goingText(e)}</small></span><span class="go" aria-hidden="true">→</span></div></a>`).join('')}</div>
    </section>
    <form class="searchbar" data-form="hero-search" role="search" aria-label="Find something to do">
      <div class="sb-field q"><label for="hq">What</label><input id="hq" name="q" placeholder="Padel, qawwali, open mic" autocomplete="off"></div>
      <div class="sb-field"><label for="hcity">Where</label><select id="hcity" name="city">${cityOpts(S.city)}<option value="all"${S.city === 'all' ? ' selected' : ''}>${allCities()}</option></select></div>
      <div class="sb-field"><label for="hwhen">When</label><select id="hwhen" name="when"><option value="any">Any day</option><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="weekend">This weekend</option><option value="week">Next 7 days</option></select></div>
      <div class="sb-field"><label for="hprice">Budget</label><select id="hprice" name="price"><option value="any">Any price</option><option value="free">Free</option><option value="u2000">Under PKR 2,000</option></select></div>
      <button class="go-btn magnet" type="submit"><span class="mag">${ic('search')}Search</span></button></form>
    ${weekGlance(week)}
    ${nearSection()}

    <section class="section-tight pb-0" id="weekend">
      <div class="cat-scroll mb-30" role="group" aria-label="Categories">${[['all', 'All']].concat(S.boot.categories.map((c) => [c.id, c.short])).map(([id, label]) => `<button class="chip" data-act="home-cat" data-cat="${id}" aria-pressed="${S.homeCat === id}">${ic(id)}${esc(label)}</button>`).join('')}</div>
      ${secHead('Coming up, <em>sorted.</em>', `Plans in ${esc(cityNames())}. Tap a category to narrow it down.`, '<a class="btn btn-ghost" href="/discover">See all <span class="arr">→</span></a>')}
      <div class="grid-cards" id="homeGrid">${homeGridHTML(homeList)}</div>
    </section>

    <section class="section" id="crews"><div class="crews-home"><div class="reveal">
      <h2 class="display h-lg">Your people are <em>out there.</em></h2>
      <p class="lede m-16-0-24">Crews are communities around one thing you love. Same faces every week, new friends every month.</p>
      <div class="row-wrap"><a class="btn btn-primary" href="/crews">Browse crews <span class="arr">→</span></a><a class="btn btn-ghost" href="/crews/new">Start a crew</a></div></div>
      <div class="crew-list">${crewsShown.map(crewRow).join('')}</div></div></section>

    ${S.boot.venues.length ? `<section class="section pt-0">
      ${secHead('Less calling. <em>More playing.</em>', 'Live court availability from venues that run their calendar on fomo. Pick a slot, pay, play.', '<a class="btn btn-ghost" href="/venues">All venues <span class="arr">→</span></a>')}
      <div class="venue-wrap"><div class="vcards">${S.boot.venues.slice(0, 4).map(venueCard).join('')}</div>
      <div class="stick">${bwShell('home', bwVenue, true)}</div></div>
    </section>` : ''}

    <section class="section pt-0"><div class="trust"><div class="reveal">
      <h2 class="display h-lg">Good plans. <em>Real people.</em></h2>
      <p class="lede mt-14">Going out with new people works when you know who they are, who you’re paying and what happens if plans change.</p>
      <div class="trust-list">${[
        ['shield', 'Verified hosts and venues', 'The badge appears only after the admin has checked who they are. Everyone else is labelled “Not yet verified”.'],
        ['money', 'No platform fees', 'The price on the listing is what you pay the host. fomo takes no cut from anyone.'],
        ['refund', 'Refund rules up front', 'Each listing shows the host’s cancellation rule before you reserve.'],
        ['chat', 'Chat without your number', 'Crew chat is for members only, and phone numbers are hidden automatically.'],
        ['star', 'Reviews from people who went', 'Only people with a completed booking can review.'],
        ['lock', 'Pay the host directly', 'Hosts add their JazzCash, Easypaisa, Raast or bank details. You pay them, they confirm, your spot is locked in. fomo never holds your money.']
      ].map(([i, t, d]) => `<div>${ic(i)}<span><b>${t}</b><span>${d}</span></span></div>`).join('')}</div>
      <a class="btn btn-ghost mt-24" href="/safety">How fomo keeps you safer <span class="arr">→</span></a></div>
      ${trustStage()}</div></section>

    <section class="section pt-0">
      ${secHead('Your weekend, <em>sorted.</em>', 'Short lists our editors keep fresh, so you can decide in a minute.')}
      <div class="edit-grid">${S.boot.collections.map((c) => { const n = evs.filter((e) => colMatch(e, c)).length; return `<a class="edit" href="/collections/${c.id}">${aura(c.cat, c.id, '')}<span class="tag tag-glass count num">${n} plan${n === 1 ? '' : 's'}</span><div class="ecap"><h3>${esc(c.title)}</h3><p>${esc(c.caption)}</p></div></a>`; }).join('')}</div>
    </section>

    <section class="section pt-0"><div class="biz"><div class="reveal">
      <p class="eyebrow">Anyone can host</p>
      <h2 class="display h-lg mt-12 title-fluid">One account to join plans <em>and host them.</em></h2>
      <ul>${['List an event in a few minutes', 'Free RSVPs or paid spots', 'Guests pay you directly', 'Confirm payments in one tap', 'See who’s coming', 'No fees, ever'].map((t) => `<li>${ic('check')}${t}</li>`).join('')}</ul>
      <div class="row-wrap"><a class="btn btn-primary" href="/host/create">List your event <span class="arr">→</span></a><a class="btn btn-ghost" href="/host/venue">List your venue</a></div>
      <p class="fhint mt-14">Padel courts, studios, crews and first-timers all use the same account. Every new listing is checked once by the fomo admin before it goes public.</p></div>
      ${dashPreview()}</div></section>

    <section class="banner">${aura('music', 'banner', '')}<div class="bin"><h2 class="display">The best plans aren’t made in the <em>group chat.</em></h2><div class="row-wrap"><a class="btn btn-white magnet" href="/discover"><span class="mag">Explore fomo <span class="arr">→</span></span></a><a class="btn btn-ink magnet" href="/host/create"><span class="mag">Host your first event</span></a></div></div></section>
  </div>`;
}
/** Seven columns, today first: the whole week readable in a few seconds. */
function weekGlance(week) {
  let cols = '';
  for (let o = 0; o < 7; o++) {
    const day = week.filter((e) => e.off === o).sort((a, b) => a.ts - b.ts);
    const ts = dayStart(o) + 12 * 3600e3;
    const label = o === 0 ? 'Today' : o === 1 ? 'Tomorrow' : fWd.format(ts);
    const more = day.length - 3;
    const href = o === 0 ? '/discover?when=today' : o === 1 ? '/discover?when=tomorrow' : '/discover?when=week';
    cols += `<div class="wg-day${o === 0 ? ' today' : ''}${day.length ? '' : ' empty'}"><div class="wg-head"><b>${label}</b><span class="muted num">${fDm.format(ts)}</span><span class="wg-n num" aria-label="${day.length} plans">${day.length}</span></div>
      ${day.length ? day.slice(0, 3).map((e) => `<a class="wg-item" href="/events/${e.id}"><span class="wg-dot c-${e.cat}" aria-hidden="true"></span><span><small class="num">${fTime.format(e.ts)}${S.loc ? ' · ' + fmtKm(distOf(e)).replace(' away', '') : ''}</small>${esc(e.title)}</span></a>`).join('') + (more > 0 ? `<a class="wg-more" href="${href}">+${more} more</a>` : '') : '<span class="muted wg-none">Nothing listed yet</span>'}</div>`;
  }
  return `<section class="week-glance" aria-labelledby="wgTitle"><div class="wg-top"><h2 class="display h-md" id="wgTitle">This week at a <em>glance.</em></h2><a class="btn btn-ghost btn-sm" href="/discover?when=week">See all ${week.length} <span class="arr">→</span></a></div><div class="wg-grid">${cols}</div></section>`;
}
/** "Near you": sorted by distance once the person shares a location, otherwise a prompt to do so. */
function nearSection() {
  if (!S.loc) {
    return `<section class="near-cta" aria-label="Plans near you"><span class="nc-ic">${ic('pin')}</span><div><b class="h-sm">What’s happening near you?</b><p class="muted m-4-0-0">Share your location and we’ll put the closest plans and courts first. It stays in your browser.</p></div><div class="row-wrap"><button class="btn btn-primary btn-sm" data-act="loc-ask">${ic('pin')}Use my location</button><button class="btn btn-ghost btn-sm" data-act="loc-pick">Pick my area</button></div></section>`;
  }
  const evs = S.boot.events.filter((e) => e.off <= 13).sort((a, b) => distOf(a) - distOf(b) || a.ts - b.ts).slice(0, 4);
  const vs = S.boot.venues.slice().sort((a, b) => distOf(a) - distOf(b)).slice(0, 3);
  return `<section class="section-tight pb-0" aria-labelledby="nearTitle">
    <div class="sec-head"><div><p class="eyebrow mb-10">${ic('pin').replace('<svg', '<svg class="ic-inline-14"')}Sorted by distance from <b>${esc(locLabel())}</b> · <button class="link" data-act="loc-menu-inline">change</button></p><h2 class="display h-lg" id="nearTitle">Happening <em>near you.</em></h2></div><a class="btn btn-ghost" href="/discover?sort=near">All plans by distance <span class="arr">→</span></a></div>
    <div class="grid-cards">${evs.map((e) => eventCard(e)).join('')}</div>
    <div class="near-venues">${vs.map((v) => `<a class="hostcard" href="/venues/${v.id}">${aura('sports', v.id, '', 'aura-thumb')}<span><span class="eyebrow">${esc(v.sport)} · ${fmtKm(distOf(v))}</span><br><b>${esc(v.name)}</b> <span class="muted">· ${esc(v.area)}</span></span></a>`).join('')}</div></section>`;
}
export function homeGridHTML(list) {
  return list.length ? list.map((e) => eventCard(e)).join('') : `<div class="empty col-full"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/host/create">Host the first one</a></div>`;
}
/** Three cards built from what is in the database right now: a host, the latest venue review and a real listing's price. */
function trustStage() {
  const listed = S.boot.events.map((e) => e.host).filter((id, i, l) => l.indexOf(id) === i);
  const hid = listed.sort((a, b) => host(b).verified - host(a).verified || host(b).reviews - host(a).reviews || host(b).hosted - host(a).hosted)[0];
  const rv = S.boot.venues.flatMap((v) => v.reviews.map((x) => ({ ...x, venue: v.name }))).filter((x) => x.rating >= 4).sort((a, b) => a.sample - b.sample || b.createdAt - a.createdAt)[0];
  const paid = S.boot.events.find((e) => !e.free && e.left > 0);
  if (!hid && !rv && !paid) return '';
  const h = hid && host(hid);
  return `<div class="trust-stage" aria-label="A host profile, a review and a booking">
    ${h ? `<div class="tcard tc-host"><p class="eyebrow mb-14">Host profile</p><div class="hrow"><span class="big-av" style="background:${avatarBg(h.name)}">${esc(initials(h.name))}</span><div><b class="h-sm">${esc(h.name)}</b><div>${vbadge(h)}</div><span class="muted fs-12_5">${esc(h.kind)} · since ${h.since}</span></div></div><div class="tc-stats"><div><b class="num">${h.hosted}</b><span>${h.hosted === 1 ? 'plan' : 'plans'} listed</span></div><div><b class="num">${h.rating ? h.rating.toFixed(1) : 'New'}</b><span>rating</span></div><div><b class="num">${h.reviews}</b><span>${h.reviews === 1 ? 'review' : 'reviews'}</span></div></div></div>` : ''}
    ${rv ? `<div class="tcard tc-review"><div class="row-wrap jc-between">${starsOf(rv.rating)}<span class="tag${rv.sample ? '' : ' tag-green'}">${rv.sample ? 'Sample review' : 'Booked'}</span></div><p class="m-12-0-10 fs-14_5">“${esc(rv.text)}”</p><span class="muted fs-12_5">${esc(rv.name)}, after ${esc(rv.venue)}</span></div>` : ''}
    ${paid ? `<div class="tcard tc-receipt"><div class="row-wrap jc-between"><p class="eyebrow">What you’d pay</p><span class="tag tag-green">No fees</span></div><div class="stack gap-8 mt-12"><div class="sumrow"><span>${esc(paid.title)} × 1</span><span class="num">${pkr(paid.minPrice)}</span></div><div class="sumrow"><span class="muted">Paid to</span><span>${esc(host(paid.host).name)}${paid.payWith ? ` · ${esc(paid.payWith)}` : ''}</span></div><div class="sumrow fw-600"><span>Total</span><span class="num">${pkr(paid.minPrice)}</span></div></div><div class="perf"></div><p class="note">${ic('check')}You send the transaction ID through fomo, and the host confirms the payment.</p></div>` : ''}
  </div>`;
}
export const starsOf = (n) => `<span class="stars" aria-label="${n} out of 5">${'★★★★★'.slice(0, n)}<span class="c-line">${'★★★★★'.slice(n)}</span></span>`;
export const reviewBox = (x) => `<div class="box p-16"><div class="row-wrap jc-between"><b>${esc(x.name)}</b>${starsOf(x.rating)}</div><p class="m-8-0-4">${esc(x.text)}</p><span class="muted fs-12_5">${x.sample ? 'Sample review' : 'Booked'} · ${fDm.format(x.createdAt)}</span></div>`;
function dashPreview() {
  const st = S.boot.stats, rows = S.boot.events.slice(0, 4);
  return `<div class="dash" aria-label="fomo right now"><div class="dash-bar"><i></i><i></i><i></i><span class="ml-8">fomo right now</span></div><div class="dash-body">
    <div class="kpis"><div class="kpi"><span>Plans</span><b class="num">${S.boot.events.length}</b><em>coming up</em></div><div class="kpi"><span>Bookings</span><b class="num">${st.booked}</b><em>for upcoming plans</em></div><div class="kpi"><span>Members</span><b class="num">${st.members.toLocaleString('en-US')}</b><em>signed up</em></div><div class="kpi"><span>Fees</span><b class="num">PKR 0</b><em>fomo takes nothing</em></div></div>
    ${rows.length ? `<div class="tbl-wrap mt-14" tabindex="0"><table class="tbl minw-0"><thead><tr><th>Next plans</th><th>When</th><th class="num">Spots</th></tr></thead><tbody>${rows.map((e) => `<tr><td><b><a class="td-none" href="/events/${e.id}">${esc(e.title)}</a></b></td><td>${whenLine(e)}</td><td class="num">${e.taken}/${e.cap}</td></tr>`).join('')}</tbody></table></div>` : ''}</div></div>`;
}
