/* Distances, the visitor’s location, and which crews and plans are theirs. */
import { CREWS, localSet, S } from './state.js';
import { ic } from './icons.js';
import { openLayer, toast } from '../components/shell.js';
import { render } from '../router.js';
import { esc } from './util.js';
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
  S.loc = loc; localSet('loc', loc);
  if (loc) { S.f.sort = 'near'; }
  else { if (S.f.sort === 'near') S.f.sort = 'relevance'; S.f.dist = 'any'; }
}
/** Asks the browser for the person's position. Nothing is sent to the server; it stays in this browser. */
export function askLocation(btn) {
  if (!('geolocation' in navigator)) { toast('This browser can’t share a location. Pick your area instead.', 'pin'); openAreaPicker(); return; }
  if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
  navigator.geolocation.getCurrentPosition((pos) => {
    const p = { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
    const area = nearestArea(p);
    setLoc({ ...p, label: area ? `near ${area}` : 'your location', ts: Date.now(), far: !area });
    toast(area ? `Showing plans near ${area} first` : 'Location on. You seem far from our cities, so distances will be large.', 'pin');
    render({ scroll: false });
  }, (err) => {
    if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('is-busy'); }
    const why = err.code === 1 ? 'Location permission was blocked.' : err.code === 3 ? 'Finding your location took too long.' : 'Your location isn’t available right now.';
    toast(`${why} Pick your area instead.`, 'pin');
    openAreaPicker();
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60e3 });
}
export function openAreaPicker() {
  const pts = S.boot.areaPoints || {};
  openLayer(`<div class="overlay-in"><div class="row-wrap jc-between mb-8"><p class="eyebrow">Where are you?</p><button class="icon-btn" data-act="layer-close" aria-label="Close">${ic('x')}</button></div>
    <h2 class="display h-md mb-8">Pick your <em>area.</em></h2><p class="muted m-0-0-18">We’ll sort plans by how close they are. This stays in your browser.</p>
    <button class="btn btn-primary mb-22" data-act="loc-ask">${ic('pin')}Use my current location</button>
    ${Object.keys(pts).map((city) => `<div class="sr-group"><p class="eyebrow mb-10">${esc(cityName(city))}</p><div class="row-wrap">${Object.keys(pts[city]).filter((a) => a !== '_city').map((a) => `<button class="chip" data-act="loc-area" data-city="${city}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`).join('')}</div>`, 'overlay');
}
export const locLabel = () => (S.loc ? S.loc.label.replace(/^near /, '') : '');
export const crewById = (id) => CREWS.find((c) => c.id === id);
export const isJoined = (id) => !!(S.me && S.me.joined.includes(id));
export const isRequested = (id) => !!(S.me && S.me.requested.includes(id));
/** The founder answers join requests; the admin does it for sample crews, which have no owner account. */
export const canManageCrew = (c) => !!(S.me && c && c.visibility === 'Members approve' && (c.ownerId ? c.ownerId === S.me.id : S.me.role === 'admin'));
export const isSaved = (id) => !!(S.me && S.me.saved.includes(id));
