/* Cards, badges, form fields and other pieces shared by several pages. */
import { esc, hash, rng } from '../core/util.js';
import { cityName, dayLabel, dayStart, host, pkr, whenLine, ymd } from '../core/time.js';
import { ic } from '../core/icons.js';
import { CAT, EV, plural, S } from '../core/state.js';
import { distOf, distTag, fmtKm, isJoined, isRequested, isSaved } from '../core/nearby.js';

export function aura(cat, seed, word, extra = '') {
  const r = rng(hash(String(seed || cat)));
  const v = () => `${Math.round(10 + r() * 80)}%`;
  return `<div class="aura a-${cat} ${extra}" style="--x1:${v()};--y1:${v()};--x2:${v()};--y2:${v()};--x3:${v()};--y3:${v()}" aria-hidden="true">${word ? `<span class="word">${esc(word)}</span>` : ''}</div>`;
}
export function avatarBg(name) {
  const pal = [['#5B3DF5', '#FF4FA3'], ['#1D3FD6', '#00D4C0'], ['#FF7A1A', '#FF4F6E'], ['#0E5E4C', '#FFC65C'], ['#4B2A9E', '#FF9EC7']];
  const p = pal[hash(String(name)) % pal.length];
  return `linear-gradient(135deg, ${p[0]}, ${p[1]})`;
}
/** Initials of real people who chose to be shown. Nothing is drawn when there is nobody to show. */
export function faces(list, n = 3) {
  if (!list || !list.length) return '';
  return `<span class="faces" aria-hidden="true">${list.slice(0, n).map((x, i) => `<span style="background:${avatarBg(x + i)}">${esc(x)}</span>`).join('')}</span>`;
}
export function vbadge(hid, compact) {
  const h = typeof hid === 'string' ? host(hid) : hid;
  return h.verified ? `<span class="vbadge">${ic('shield')}${compact ? 'Verified' : 'Verified host'}</span>` : `<span class="vbadge pending">${ic('shieldQ')}Not yet verified</span>`;
}
export const priceLabel = (e) => (e.free ? '<span class="price free">Free</span>' : `<span class="price num">${e.tiers.length > 1 ? 'From ' : ''}${pkr(e.minPrice)} <small>/ person</small></span>`);
export function spotsLabel(e) {
  if (e.left === 0) return '<span class="spots c-red">Sold out</span>';
  if (e.left === 1) return '<span class="spots">One spot left</span>';
  if (e.left <= 10) return `<span class="spots">${e.left} spots left</span>`;
  return '';
}
function cardBadge(e) {
  if (e.left === 0) return 'Sold out';
  if (e.left === 1) return 'One spot left';
  if (e.left <= 5) return `${e.left} spots left`;
  if (e.age === 18) return '18+ · licensed venue';
  if (e.free) return 'Free';
  if (e.taken / e.cap > 0.7) return 'Selling fast';
  return CAT[e.cat].short;
}
export const saveBtn = (id) => { const on = isSaved(id); return `<button class="save" data-act="save" data-id="${id}" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save for later'}">${ic('heart')}</button>`; };
export const goingText = (e) => (e.taken ? `${e.taken.toLocaleString('en-US')} going` : 'Be the first');
const going = (e) => `<span class="going">${faces(e.going, 3)}${goingText(e)}</span>`;

export function eventCard(e, variant) {
  const h = host(e.host);
  if (variant === 'wide') {
    return `<article class="ecard wide"><a class="art d-block" href="/events/${e.id}" tabindex="-1" aria-hidden="true">${aura(e.cat, e.id + 'w', e.word)}</a>
      <div class="stack gap-14"><p class="eyebrow"><b>${esc(CAT[e.cat].name)}</b> · ${whenLine(e)}</p><h3><a href="/events/${e.id}">${esc(e.title)}</a></h3><p class="muted m-0">${esc(e.desc)}</p>
      <div class="row-wrap gap-16">${priceLabel(e)}${vbadge(e.host)}${going(e)}</div>
      <div class="row-wrap"><a class="btn btn-primary btn-sm" href="/events/${e.id}">${e.free ? 'RSVP' : 'Reserve a spot'} <span class="arr">→</span></a>${saveBtn(e.id)}</div></div></article>`;
  }
  if (variant === 'list') {
    return `<article class="ecard list"><a class="art" href="/events/${e.id}" tabindex="-1" aria-hidden="true">${aura(e.cat, e.id, '')}</a><div class="minw-0"><p class="eyebrow">${esc(CAT[e.cat].short)} · ${whenLine(e)}</p><h3 class="mt-4"><a href="/events/${e.id}">${esc(e.title)}</a></h3><p class="meta">${esc(e.place)}${S.loc ? ' · ' + distTag(e) : ''}</p></div><div class="side stack gap-6 ai-end">${priceLabel(e)}${spotsLabel(e)}</div></article>`;
  }
  return `<article class="ecard"><div class="art">${aura(e.cat, e.id, e.word)}</div>
    <div class="over"><span class="tag tag-glass">${esc(cardBadge(e))}</span>${saveBtn(e.id)}</div>
    <div class="row1"><h3><a href="/events/${e.id}">${esc(e.title)}</a></h3>${h.rating ? `<span class="going c-ink fw-500">${ic('star').replace('<svg', '<svg class="ic-13"')}${h.rating.toFixed(1)}</span>` : ''}</div>
    <p class="meta">${esc(e.area)} · ${whenLine(e)}</p>${S.loc ? `<p class="meta mt-n4">${distTag(e)}</p>` : ''}
    <div class="foot">${priceLabel(e)}${going(e)}</div></article>`;
}
export function crewRow(c) {
  const joined = isJoined(c.id);
  const next = c.events.map((id) => EV[id]).filter(Boolean)[0];
  return `<div class="crew-row">${aura(c.cat, c.id, '')}<div class="minw-0"><b><a href="/crews/${c.id}">${esc(c.name)}</a></b><div class="sub">${faces(c.faces, 4)}<span class="num">${plural(c.members, 'member')}</span>${next ? `<span>·</span><span>Next: ${esc(dayLabel(next.ts))}</span>` : ''}</div></div>
    <button class="btn btn-sm ${joined ? 'btn-ink' : 'btn-ghost'}" data-act="${joined || isRequested(c.id) ? 'leave' : 'join'}" data-crew="${c.id}" aria-pressed="${joined}">${joined ? 'Joined' : isRequested(c.id) ? 'Requested' : c.visibility === 'Members approve' ? 'Ask to join' : 'Join'}</button></div>`;
}
export function crewCard(c) {
  const joined = isJoined(c.id);
  const next = c.events.map((id) => EV[id]).filter(Boolean)[0];
  return `<article class="ccard"><div class="art">${aura(c.cat, c.id + 'c', c.word)}</div><div class="cbody">
    <div class="row-wrap gap-6"><span class="tag">${esc(CAT[c.cat].short)}</span>${c.status === 'pending' ? '<span class="tag tag-warn">In review</span>' : ''}${joined ? '<span class="tag tag-ink">Joined</span>' : isRequested(c.id) ? '<span class="tag tag-violet">Requested</span>' : ''}</div>
    <h3><a href="/crews/${c.id}">${esc(c.name)}</a></h3><p>${esc(c.desc)}</p>
    <p class="fs-13_5 c-ink">${next ? `Next: ${esc(next.title)}, ${dayLabel(next.ts)}` : '<span class="muted">No upcoming plans yet</span>'}</p>
    <div class="cfoot"><span class="row-wrap gap-8">${faces(c.faces, 3)}<span class="muted num">${plural(c.members, 'member')}</span></span><span class="muted">${esc(cityName(c.city))}</span></div></div></article>`;
}
export function slotState(v, ci, off, h) {
  const a = S.av[ymd(dayStart(off))];
  if (!a || !a.venues[v.id]) return 'unknown';
  const vv = a.venues[v.id];
  return (vv.courts[ci] || [])[h - vv.open] || 'past';
}
export const slotPrice = (v, h) => (h >= 17 ? v.peak : v.price);
function venueOpenCount(v, off) { let n = 0; v.courts.forEach((_, ci) => { for (let h = v.open; h < v.close; h++) if (slotState(v, ci, off, h) === 'open') n++; }); return n; }
export function venueCard(v) {
  const off = S.vf.off || 0;
  let dots = '';
  for (let h = 17; h < 23; h++) dots += `<i class="${slotState(v, 0, off, h) === 'open' ? 'on' : ''}"></i>`;
  return `<article class="vcard"><div class="art">${aura('sports', v.id, v.sport.toLowerCase())}</div>
    <div class="over"><span class="tag tag-glass">${esc(v.indoor ? 'Indoor' : 'Outdoor')}</span>${v.verified ? `<span class="tag tag-glass">${ic('shield')}Verified</span>` : ''}</div>
    <div><p class="eyebrow">${esc(v.area)}, ${esc(cityName(v.city))}${v.rating ? ` · ★ ${v.rating.toFixed(1)}` : ''}${S.loc ? ` · <b>${fmtKm(distOf(v))}</b>` : ''}</p><h3 class="mt-4"><a href="/venues/${v.id}">${esc(v.name)}</a></h3></div>
    <div class="fac">${v.facilities.slice(0, 3).map((f) => `<span>${esc(f)}</span>`).join('')}</div>
    <div class="row-wrap jc-between"><span class="price num">${pkr(v.price)} <small>/ hour</small></span><span class="row-wrap gap-8 fs-12" title="Evening slots, 5 PM to 11 PM"><span class="avail-dots" aria-hidden="true">${dots}</span><span class="muted num">${venueOpenCount(v, off)} open</span></span></div>
    <a class="btn btn-ghost btn-sm" href="/venues/${v.id}">Check availability <span class="arr">→</span></a></article>`;
}
export const secHead = (title, sub, link) => `<div class="sec-head reveal"><div><h2 class="display h-lg">${title}</h2>${sub ? `<p class="lede">${sub}</p>` : ''}</div>${link || ''}</div>`;
export function mapPlate(label) {
  let s = 0; for (let i = 0; i < label.length; i++) s += label.charCodeAt(i);
  let roads = '';
  for (let k = 0; k < 7; k++) {
    roads += `<line x1="${k * 120 + (s % 40)}" y1="0" x2="${k * 120 + (s % 40) - 60}" y2="200" stroke="#E3DFD8" stroke-width="${k % 3 === 0 ? 7 : 3}"/>`;
    roads += `<line x1="0" y1="${k * 36 + (s % 20)}" x2="800" y2="${k * 36 + (s % 20) + 20}" stroke="#ECE9E3" stroke-width="${k % 2 ? 3 : 5}"/>`;
  }
  return `<div class="mapplate" role="img" aria-label="Map of ${esc(label)}"><svg viewBox="0 0 800 200" preserveAspectRatio="xMidYMid slice"><rect width="800" height="200" fill="#F7F5F1"/><path d="M0 150 C 200 120, 300 190, 520 150 S 800 130, 800 130 V200 H0z" fill="#E6F2EA"/>${roads}<circle cx="400" cy="96" r="30" fill="rgba(91,61,245,.15)"/><circle cx="400" cy="96" r="9" fill="#5B3DF5"/><text x="420" y="80" fill="#0E0E11" font-family="Geist, sans-serif" font-size="18" font-weight="600">${esc(label)}</text></svg></div>`;
}
export function qrSVG(seed) {
  const n = 25; let cells = ''; let h = hash(seed);
  const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#0E0E11"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#0E0E11"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    if ((h >>> 16) % 100 < 46) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }
  return `<svg viewBox="0 0 25 25" shape-rendering="crispEdges" role="img" aria-label="Ticket code pattern (demo, not a scannable QR)"><g fill="#0E0E11">${cells}</g>${finder(0, 0)}${finder(18, 0)}${finder(0, 18)}</svg>`;
}
export function field(id, label, input, cls = '', hint = '') {
  return `<div class="${cls}"><label class="flabel" for="${id}">${label}</label>${input}<div class="fhint" id="${id}-msg" data-hint="${esc(hint)}">${esc(hint)}</div></div>`;
}
export const alertBox = (kind, icon, html) => `<div class="alert ${kind}">${ic(icon)}<span>${html}</span></div>`;
