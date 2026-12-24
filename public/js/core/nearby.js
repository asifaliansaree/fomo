/* Distances, the visitor’s location, and which crews and plans are theirs. */
import { CREWS, localSet, S } from './state.js';
import { ic } from './icons.js';
import { openLayer, toast } from '../components/shell.js';
import { render } from '../router.js';
import { API } from './api.js';
import { $, esc } from './util.js';
import { cityName } from './time.js';

/** Straight-line distance in km (haversine). Good enough to rank plans across the twin cities. */
function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const distOf = (x) => (S.loc && x && Number.isFinite(x.lat) ? km(S.loc, x) : null);
export const fmtKm = (d) => (d == null ? '' : d < 1 ? `${Math.max(100, Math.round(d * 10) * 100)} m away` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km away`);
export const distTag = (x) => { const d = distOf(x); return d == null ? '' : `<span class="dist">${ic('pin')}${fmtKm(d)}</span>`; };
/** The closest known area to a point, used as a friendly label ("near F-7"). */
export function nearestArea(p) {
  let best = null;
  Object.values(S.boot.areaPoints || {}).forEach((m) => Object.entries(m).forEach(([name, ll]) => {
    if (name === '_city') return;
    const d = km(p, { lat: ll[0], lng: ll[1] });
    if (!best || d < best.d) best = { name, d };
  }));
  return best && best.d < 25 ? best.name : null;
}
export function setLoc(loc) {
  if (!loc || !loc.live) stopFollowing();
  S.loc = loc; localSet('loc', loc);
  if (loc) { S.f.sort = 'near'; }
  else { if (S.f.sort === 'near') S.f.sort = 'relevance'; S.f.dist = 'any'; }
}
/* The current location. After the person allows it once, it follows them: moving updates the distances by itself. */
const MOVED_KM = 0.15, RENAME_KM = 0.3;
const FOLLOW_ON = ['home', 'discover', 'collection', 'category', 'events', 'event', 'venues', 'venue'];
let watchId = null, named = null;

function stopFollowing() { if (watchId !== null) navigator.geolocation.clearWatch(watchId); watchId = null; named = null; }
/** Shows a new position without interrupting: not while something is open or being typed. */
function refreshQuietly() {
  const el = document.activeElement;
  const busyNow = $('#layer').innerHTML || document.querySelector('[aria-expanded="true"]') || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  if (!busyNow && S.route && FOLLOW_ON.includes(S.route.name)) render({ scroll: false });
}
/** Asks our server for the name of the place. Only the rounded position is sent, and it isn't stored. */
async function nameIt(p) {
  if (named && km(named, p) < RENAME_KM) return;
  named = p;
  try {
    const { name } = await API.post('/api/location/name', { lat: +p.lat.toFixed(3), lng: +p.lng.toFixed(3) });
    if (!name || !S.loc || !S.loc.live || named !== p || S.loc.label === `near ${name}`) return;
    S.loc = { ...S.loc, label: `near ${name}` }; localSet('loc', S.loc);
    refreshQuietly();
  } catch (e) { /* the nearest known area stays as the label */ }
}
function usePosition(pos, first) {
  const p = { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
  if (!first && (!S.loc || !S.loc.live)) return;
  if (!first && km(S.loc, p) < MOVED_KM) { S.loc.ts = Date.now(); localSet('loc', S.loc); return; }
  const area = nearestArea(p);
  const loc = { ...p, label: area ? `near ${area}` : 'your location', ts: Date.now(), far: !area, live: true };
  if (first) setLoc(loc); else { S.loc = loc; localSet('loc', loc); }
  if (first) { toast(area ? `Showing plans near ${area} first` : 'Location on. You seem far from our cities, so distances will be large.', 'pin'); render({ scroll: false }); } else refreshQuietly();
  nameIt(p);
}
function follow() {
  if (watchId !== null) return;
  watchId = navigator.geolocation.watchPosition((pos) => usePosition(pos, false), (err) => { if (err.code === 1) stopFollowing(); }, { enableHighAccuracy: false, maximumAge: 60e3 });
}
/** After a reload: carry on following, but only if the browser already allows it, so nobody is asked unprompted. */
export async function resumeLocation() {
  if (!S.loc || !S.loc.live || !navigator.permissions || !('geolocation' in navigator)) return;
  try { if ((await navigator.permissions.query({ name: 'geolocation' })).state === 'granted') follow(); } catch (e) { /* not supported here */ }
}
export function askLocation(btn) {
  if (!('geolocation' in navigator)) { toast('This browser can’t share a location. Pick your area instead.', 'pin'); openAreaPicker(); return; }
  if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
  const found = (pos) => { named = null; usePosition(pos, true); follow(); };
  const failed = (err) => {
    if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('is-busy'); }
    if (err.code !== 1) toast(`${err.code === 3 ? 'Finding your location took too long.' : 'Your location isn’t available right now.'} Pick your area instead.`, 'pin');
    openAreaPicker(err.code === 1);
  };
  // Precise first. Computers without GPS may only manage a rough position, so try that before giving up.
  navigator.geolocation.getCurrentPosition(found, (err) => {
    if (err.code === 1) failed(err);
    else navigator.geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60e3 });
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30e3 });
}
/** A page can't undo a blocked permission itself, so say exactly where the switch is. */
function howToAllow() {
  const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua), mac = /Macintosh/.test(ua), safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua);
  const site = ios ? 'Tap the page button left of the address, then <b>Website Settings → Location → Allow</b>.'
    : safari ? 'In the menu bar choose <b>Safari → Settings → Websites → Location</b>, and set this site to <b>Allow</b>.'
      : 'Click the icon left of the address and set <b>Location</b> to <b>Allow</b>.';
  const device = ios ? 'Check <b>Settings → Privacy &amp; Security → Location Services</b> is on for your browser.'
    : mac ? 'Open <b>System Settings → Privacy &amp; Security → Location Services</b> and switch it on, for your browser too.' : 'Check that location is switched on for your device.';
  return `<div class="box mb-22" role="status"><b>Your location is blocked</b><ol class="m-0 mt-8"><li>${site}</li><li>${device}</li><li>Reload this page and tap <b>Use my current location</b>.</li></ol></div>`;
}
export function openAreaPicker(blocked = false) {
  const pts = S.boot.areaPoints || {};
  openLayer(`<div class="overlay-in"><div class="row-wrap jc-between mb-8"><p class="eyebrow">Where are you?</p><button class="icon-btn" data-act="layer-close" aria-label="Close">${ic('x')}</button></div>
    <h2 class="display h-md mb-8">Pick your <em>area.</em></h2><p class="muted m-0-0-18">We’ll sort plans by how close they are. The area you pick stays in your browser.</p>${blocked === true ? howToAllow() : ''}
    <button class="btn btn-primary mb-22" data-act="loc-ask">${ic('pin')}Use my current location</button>
    ${Object.keys(pts).map((city) => `<div class="sr-group"><p class="eyebrow mb-10">${esc(cityName(city))}</p><div class="row-wrap">${Object.keys(pts[city]).filter((a) => a !== '_city').map((a) => `<button class="chip" data-act="loc-area" data-city="${city}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`).join('')}<p class="muted fs-14">With your current location, a position rounded to about 100 m is used to look up the place’s name, © <a class="link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>. We don’t store it.</p></div>`, 'overlay');
}
export const locLabel = () => (S.loc ? S.loc.label.replace(/^near /, '') : '');
export const crewById = (id) => CREWS.find((c) => c.id === id);
export const isJoined = (id) => !!(S.me && S.me.joined.includes(id));
export const isRequested = (id) => !!(S.me && S.me.requested.includes(id));
/** The founder answers join requests; the admin does it for sample crews, which have no owner account. */
export const canManageCrew = (c) => !!(S.me && c && c.visibility === 'Members approve' && (c.ownerId ? c.ownerId === S.me.id : S.me.role === 'admin'));
export const isSaved = (id) => !!(S.me && S.me.saved.includes(id));
