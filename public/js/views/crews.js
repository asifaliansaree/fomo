/* Crews list, crew page with chat and join requests, and the new-crew form. */
import { allCities, CAT, cityOpts, CREWS, EV, plural, S } from '../core/state.js';
import { textMatch } from '../core/search.js';
import { alertBox, aura, avatarBg, crewCard, eventCard, faces, field, vbadge } from '../components/cards.js';
import { ic } from '../core/icons.js';
import { esc } from '../core/util.js';
import { canManageCrew, crewById, isJoined, isRequested } from '../core/nearby.js';
import { view404 } from './info.js';
import { cityName, dayLabel, fTime, host, initials } from '../core/time.js';
import { gate } from './auth.js';

export function crewList() {
  const list = CREWS.filter((c) => (S.ccat === 'all' || c.cat === S.ccat) && (S.ccity === 'all' || c.city === S.ccity) && textMatch(S.cq, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms]));
  return list.sort(S.csort === 'new' ? (a, b) => b.createdAt - a.createdAt : (a, b) => b.members - a.members);
}
export function crewResults(list) { return `<h2 class="h-sm num mb-20" aria-live="polite">${list.length} crew${list.length === 1 ? '' : 's'}</h2>${list.length ? `<div class="grid-cards">${list.map(crewCard).join('')}</div>` : '<div class="empty"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/crews/new">Start this crew</a></div>'}`; }
export function viewCrews() {
  const feat = CREWS.filter((c) => c.featured);
  return `<div class="wrap page-top"><div class="sec-head"><div><p class="eyebrow mb-10">Crews · ${plural(CREWS.length, 'community', 'communities')}</p><h1 class="display h-xl">Your people are<br><em>out there.</em></h1></div><a class="btn btn-primary" href="/crews/new">${ic('plus')}Start a crew</a></div>
    <h2 class="eyebrow mb-14"><b>Featured</b></h2><div class="grid-cards cols-fill-320">${feat.map(crewCard).join('')}</div>
    <div class="box mt-48"><form class="fb-row cols-search-3" data-form="cfilters" aria-label="Filter crews"><div class="q qwrap">${ic('search')}<label for="cq" class="sr">Search crews</label><input id="cq" class="field" data-cf="cq" placeholder="Search by interest: hiking, film, kitab" value="${esc(S.cq)}"></div>
      <div><label for="ccat" class="sr">Category</label><select id="ccat" class="field" data-cf="ccat"><option value="all">All interests</option>${S.boot.categories.map((c) => `<option value="${c.id}"${S.ccat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label for="ccity" class="sr">City</label><select id="ccity" class="field" data-cf="ccity"><option value="all">${allCities()}</option>${cityOpts(S.ccity)}</select></div>
      <div><label for="csort" class="sr">Sort</label><select id="csort" class="field" data-cf="csort"><option value="popular"${S.csort === 'popular' ? ' selected' : ''}>Most members</option><option value="new"${S.csort === 'new' ? ' selected' : ''}>Newest</option></select></div></form></div>
    <div class="py-28-90" id="crewResults">${crewResults(crewList())}</div></div>`;
}
export function viewCrew(id) {
  const c = crewById(id); if (!c) return view404();
  const joined = isJoined(c.id), requested = isRequested(c.id), approve = c.visibility === 'Members approve', isOwner = S.me && c.ownerId === S.me.id;
  const evs = c.events.map((x) => EV[x]).filter(Boolean);
  const related = CREWS.filter((x) => x.id !== c.id && x.status === 'published').sort((a, b) => (b.cat === c.cat) - (a.cat === c.cat)).slice(0, 3);
  const msgs = S.chat[c.id];
  let chat;
  if (joined && msgs) {
    chat = `<div class="box"><div class="row-wrap jc-between mb-12"><b>Crew chat</b><span class="tag">Members only · numbers hidden</span></div><div class="chat" id="chatList" tabindex="0" role="log" aria-label="Crew chat">${msgs.map((m) => `<div class="msg${m.me ? ' me' : ''}"><small>${esc(m.name)}</small>${esc(m.text)}</div>`).join('') || '<p class="muted">No messages yet. Say hi.</p>'}</div>
      <form data-form="chat" data-crew="${c.id}" class="row-wrap mt-12 nowrap" novalidate><label for="chatIn" class="sr">Message</label><input id="chatIn" name="text" class="field" placeholder="Write to the crew" maxlength="500" autocomplete="off"><button class="btn btn-primary btn-sm" type="submit">Send</button></form></div>`;
  } else {
    chat = `<div class="box ta-center"><span class="ic-circle small">${ic('lock')}</span><p class="h-sm">Members-only chat</p><p class="muted empty-note">${requested ? 'Your request is with the crew’s founder. The chat opens here as soon as they let you in.' : `${approve ? 'Ask to join, and once the founder approves you can read and post.' : 'Join the crew to read and post.'} The server checks membership on every message, not just this screen.`}</p><button class="btn ${requested ? 'btn-ghost' : 'btn-primary'} btn-sm" data-act="${requested ? 'leave' : 'join'}" data-crew="${c.id}">${requested ? 'Withdraw request' : approve ? 'Ask to join' : 'Join to chat'}</button></div>`;
  }
  const hostsHtml = c.hosts.map((hid) => { const h = host(hid); return `<div class="row-wrap nowrap"><span class="avatar cur-default" style="background:${avatarBg(h.name)}">${esc(initials(h.name))}</span><span><b class="fs-14">${esc(h.name)}</b><br>${vbadge(hid, true)}</span></div>`; }).join('') + (c.ownerName ? `<div class="row-wrap nowrap"><span class="avatar cur-default" style="background:${avatarBg(c.ownerName)}">${esc(initials(c.ownerName))}</span><span><b class="fs-14">${esc(c.ownerName)}${isOwner ? ' (you)' : ''}</b><br><span class="muted fs-12_5">Founder</span></span></div>` : '');
  return `<div class="wrap"><section class="dhero"><div class="art">${aura(c.cat, c.id + 'hero', c.word)}</div>
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/crews">Crews</a><span aria-hidden="true">/</span><span>${esc(CAT[c.cat].name)}</span></nav>
    <h1 class="display">${esc(c.name)}</h1><div class="row-wrap mt-16 gap-8"><span class="tag tag-ink">${esc(CAT[c.cat].short)}</span><span class="tag">${esc(cityName(c.city))}</span><span class="tag">${esc(c.visibility || 'Public')}</span>${c.status === 'pending' ? '<span class="tag tag-warn">In review · only you can see this</span>' : ''}</div></section>
    <div class="detail"><div class="minw-0">
      ${c.status === 'pending' ? alertBox('warn', 'info', '<b>Submitted for review.</b> The trust team approves new crews before they appear in search. Until then only you can see this page.') : ''}
      <div class="dsec"><h2>About</h2><p>${esc(c.desc)}</p></div>
      <div class="dsec"><h2>Upcoming</h2>${evs.length ? `<div>${evs.map((e) => eventCard(e, 'list')).join('')}</div>` : `<p class="muted">No plans yet. ${isOwner ? (c.status === 'published' ? `<a class="link" href="/host/create?crew=${encodeURIComponent(c.id)}">Create the first one</a>.` : 'You can add one once the crew is approved.') : 'Join to hear when the first one is posted.'}</p>`}</div>
      ${canManageCrew(c) ? `<div class="dsec"><h2>Join requests</h2>${joinRequests(c)}</div>` : ''}<div class="dsec"><h2>Chat</h2>${chat}</div>
      <div class="dsec bb-0"><h2>Crew rules</h2><ul class="ticks">${(c.rules || []).map((r) => `<li>${ic('check')}${esc(r)}</li>`).join('')}</ul></div></div>
    <aside class="panel" aria-label="Membership"><div class="row-wrap jc-between"><span class="num big-num">${c.members.toLocaleString('en-US')}</span>${faces(c.faces, 4)}</div><span class="muted mt-n10 fs-13_5">${c.members === 1 ? 'member' : 'members'}</span>
      ${joined ? `${alertBox('ok', 'check', '<b>You’re in.</b> Meet your new weekend crew.')}<button class="btn btn-ghost btn-block" data-act="leave" data-crew="${c.id}">Leave crew</button>` : requested ? `${alertBox('info', 'info', '<b>Request sent.</b> The founder decides who joins this crew.')}<button class="btn btn-ghost btn-block" data-act="leave" data-crew="${c.id}">Withdraw request</button>` : `<button class="btn btn-primary btn-block" data-act="join" data-crew="${c.id}">${approve ? 'Ask to join' : 'Join crew'}</button>`}
      <div><p class="eyebrow mb-12">Hosts</p><div class="stack gap-12">${hostsHtml}</div></div>
      <button class="link as-start fs-13" data-act="report-open" data-type="crew" data-id="${c.id}">Report this crew</button><div id="reportBox"></div></aside></div>
    <section class="section-tight bt-line"><h2 class="display h-md mb-24">Related <em>crews.</em></h2><div class="grid-cards">${related.map(crewCard).join('')}</div></section></div>`;
}
function joinRequests(c) {
  const open = S.requests[c.id] || [];
  if (!open.length) return '<p class="muted">Nobody is waiting. New requests show up here for you to approve or decline.</p>';
  return `<ul class="req-list">${open.map((q) => `<li class="box"><span><b>${esc(q.name)}</b><br><span class="muted">Asked ${esc(dayLabel(q.createdAt))}, ${fTime.format(q.createdAt)}</span></span><span class="row-wrap"><button class="btn btn-primary btn-sm" data-act="req-decide" data-crew="${c.id}" data-id="${esc(q.id)}" data-d="approve" aria-label="Approve ${esc(q.name)}">Approve</button><button class="btn btn-ghost btn-sm" data-act="req-decide" data-crew="${c.id}" data-id="${esc(q.id)}" data-d="decline" aria-label="Decline ${esc(q.name)}">Decline</button></span></li>`).join('')}</ul>`;
}
export function viewCrewNew() {
  if (!S.me) return gate('Sign in to start a crew', 'Crews are run by verified members, so people know who they’re meeting.', '/crews/new');
  return `<div class="wrap page-top maxw-880"><p class="eyebrow mb-10">New crew</p><h1 class="display h-xl">Start <em>something.</em></h1><p class="lede mt-14">Tell people what your crew is about. New crews are reviewed before they show up in search.</p>
    <form class="box form-grid m-32-0-90" data-form="crew-new" novalidate>
      ${field('cn-name', 'Crew name', '<input id="cn-name" class="field" name="name" maxlength="60" placeholder="Sunrise Runners F-9">', 'full')}
      ${field('cn-desc', 'What happens in this crew?', '<textarea id="cn-desc" class="field" name="desc" maxlength="280" placeholder="What you do, how often, who it’s for."></textarea>', 'full', '40 to 280 characters.')}
      ${field('cn-cat', 'Category', `<select id="cn-cat" class="field" name="cat">${S.boot.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('cn-city', 'City', `<select id="cn-city" class="field" name="city">${cityOpts(S.city)}</select>`)}
      ${field('cn-vis', 'Who can join?', '<select id="cn-vis" class="field" name="visibility"><option>Public</option><option>Members approve</option></select>')}
      ${field('cn-first', 'First plan idea (optional)', '<input id="cn-first" class="field" name="first" maxlength="80" placeholder="Saturday 7 AM, F-9 Park loop">')}
      ${field('cn-rules', 'Crew rules', '<textarea id="cn-rules" class="field" name="rules" placeholder="One rule per line">Be on time or give your spot back\nRespect everyone\nNo sharing phone numbers in chat</textarea>', 'full', 'One per line, up to 8.')}
      <label class="check full"><input type="checkbox" name="policy" id="cn-policy"> I’ll follow fomo’s community rules and won’t list anything prohibited (alcohol, drugs, gambling, unlicensed night events).</label>
      <div class="full" id="cn-policy-msg"></div><div class="full" id="cn-err" aria-live="polite"></div>
      <div class="full row-wrap"><button class="btn btn-primary" type="submit">Submit for review</button><a class="btn btn-ghost" href="/crews">Cancel</a></div></form></div>`;
}
