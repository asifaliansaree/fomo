/* Turns the address into a page: loads what it needs, then draws it. */
import { ensureAv } from './components/booking-widget.js';
import { CAT, EV, FDEF, S, VEN } from './core/state.js';
import { API } from './core/api.js';
import { canManageCrew, crewById, isJoined } from './core/nearby.js';
import { closeLayer, closeMenu, renderFooter, renderNav, resetSearch } from './components/shell.js';
import { setJsonLd, viewDiscover, viewEvent, viewEvents } from './views/discover.js';
import { view404, viewError, viewHelp, viewSafety } from './views/info.js';
import { viewHome } from './views/home.js';
import { colById } from './core/search.js';
import { $, $$, esc, reduceMotion } from './core/util.js';
import { viewVenue, viewVenues } from './views/venues.js';
import { viewCrew, viewCrewNew, viewCrews } from './views/crews.js';
import { holdTimer, tickHold, viewCheckout } from './views/checkout.js';
import { viewLogin, viewReset, viewSignup } from './views/auth.js';
import { viewAccount } from './views/account.js';
import { viewHost } from './views/host.js';
import { viewAdmin } from './views/admin.js';
import { syncGlides } from './components/motion.js';

let lastPath = location.pathname + location.search;
export const setLastPath = (p) => { lastPath = p; };
export function parse() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  const q = Object.fromEntries(new URLSearchParams(location.search));
  const [a, b] = seg;
  if (!a) return { name: 'home', group: 'home', q };
  if (a === 'discover') return { name: 'discover', group: 'discover', q };
  if (a === 'collections' && b) return { name: 'collection', id: b, group: 'discover', q };
  if (a === 'categories' && b) return { name: 'category', id: b, group: 'discover', q };
  if (a === 'events') return b ? { name: 'event', id: b, group: 'events' } : { name: 'events', group: 'events' };
  if (a === 'venues') return b ? { name: 'venue', id: b, group: 'venues' } : { name: 'venues', group: 'venues' };
  if (a === 'crews') return b === 'new' ? { name: 'crew-new', group: 'crews' } : b ? { name: 'crew', id: b, group: 'crews' } : { name: 'crews', group: 'crews' };
  if (a === 'account') return { name: 'account', id: b || 'profile', group: 'account' };
  if (a === 'host') return { name: 'host', id: b || 'overview', sub: seg[2] || null, group: 'host' };
  if (['checkout', 'login', 'signup', 'reset', 'admin', 'help'].includes(a)) return { name: a, group: a };
  if (a === 'safety') return { name: 'safety', id: b, group: 'safety' };
  return { name: '404', group: '404' };
}
const TITLES = { discover: 'Explore', events: 'Events', venues: 'Venues', crews: 'Crews', checkout: 'Checkout', login: 'Log in', reset: 'Reset your password', signup: 'Create account', host: 'Your hosting', admin: 'Admin console', safety: 'Safety', help: 'Help', account: 'Your account', 'crew-new': 'Start a crew', '404': 'Not found' };

async function ensure(r) {
  const jobs = [];
  if (r.name === 'home') jobs.push(ensureAv((S.bw.home && S.bw.home.off) || 0), ensureAv(S.vf.off || 0));
  if (r.name === 'venues') jobs.push(ensureAv(S.vf.off));
  if (r.name === 'venue') { if (!S.bw.venue || S.bw.venue.venueId !== r.id) S.bw.venue = { venueId: r.id, off: S.vf.off || 0, court: 0, hour: null, loading: false }; jobs.push(ensureAv(S.bw.venue.off)); }
  if (r.name === 'host' && r.id === 'venue' && S.me && S.me.role === 'admin') for (let o = 0; o < 7; o++) jobs.push(ensureAv(o));
  if (S.me) {
    if (r.name === 'account') jobs.push(API.get('/api/me/bookings').then((d) => { S.bookings = d.bookings; }));
    if (r.name === 'host') jobs.push(API.get('/api/host/overview').then((d) => { S.hostOverview = d; }));
    if (r.name === 'host' && ['overview', 'events', 'edit'].includes(r.id)) jobs.push(API.get('/api/host/events').then((d) => { S.hostEvents = d.events; }));
    if (r.name === 'host' && r.id === 'guests') jobs.push(API.get('/api/host/bookings').then((d) => { S.hostBookings = d.bookings; }));
    if (r.name === 'crew' && canManageCrew(crewById(r.id))) jobs.push(API.get(`/api/crews/${encodeURIComponent(r.id)}/requests`).then((d) => { S.requests[r.id] = d.requests; }));
    if (r.name === 'crew' && isJoined(r.id)) jobs.push(API.get(`/api/crews/${encodeURIComponent(r.id)}/messages`).then((d) => { S.chat[r.id] = d.messages; }).catch(() => { S.chat[r.id] = null; }));
    if (r.name === 'admin') { S.adminErr = null; jobs.push(API.get('/api/admin/queue').then((d) => { S.adminQ = d; }).catch((e) => { if (e.status === 403 || e.status === 401) S.adminErr = e; else throw e; })); }
  }
  await Promise.all(jobs);
}

export let renderToken = 0;
export async function render(opts = {}) {
  S.cleanups.forEach((f) => { try { f(); } catch (e) { /* ignore */ } }); S.cleanups = [];
  closeMenu(); closeLayer(); setJsonLd(null);
  const r = parse(); S.route = r;
  const token = ++renderToken;
  const slow = setTimeout(() => document.body.classList.add('loading'), 120);
  let err = null;
  try { await ensure(r); } catch (e) { err = e; }
  clearTimeout(slow); document.body.classList.remove('loading');
  if (token !== renderToken) return;

  if (r.name === 'discover') S.f = { ...FDEF, view: S.f.view, ...pickQuery(r.q) };
  if (r.name === 'collection') S.f = { ...FDEF, col: r.id };
  if (r.name === 'category') S.f = { ...FDEF, cat: r.id };
  let html, title = TITLES[r.name] || 'fomo';
  if (err) html = viewError(err);
  else switch (r.name) {
    case 'home': html = viewHome(); break;
    case 'discover': html = viewDiscover(); break;
    case 'collection': { const c = colById(r.id); html = c ? viewDiscover() : view404(); title = c ? c.title : 'Not found'; break; }
    case 'category': html = CAT[r.id] ? viewDiscover(esc(CAT[r.id].name)) : view404(); title = CAT[r.id] ? CAT[r.id].name : 'Not found'; break;
    case 'events': html = viewEvents(); break;
    case 'event': html = viewEvent(r.id); title = EV[r.id] ? EV[r.id].title : 'Not found'; break;
    case 'venues': html = viewVenues(); break;
    case 'venue': html = viewVenue(r.id); title = VEN[r.id] ? VEN[r.id].name : 'Not found'; break;
    case 'crews': html = viewCrews(); break;
    case 'crew': html = viewCrew(r.id); title = crewById(r.id) ? crewById(r.id).name : 'Not found'; break;
    case 'crew-new': html = viewCrewNew(); break;
    case 'checkout': html = viewCheckout(); break;
    case 'login': html = viewLogin(); break;
    case 'signup': html = viewSignup(); break;
    case 'reset': html = viewReset(); break;
    case 'account': html = viewAccount(r.id); break;
    case 'host': html = viewHost(r.id, r.sub); break;
    case 'admin': html = viewAdmin(); break;
    case 'safety': html = viewSafety(); break;
    case 'help': html = viewHelp(); break;
    default: html = view404();
  }
  document.title = r.name === 'home' ? 'fomo · Your city. Your people. Your next story.' : `${title} · fomo`;
  document.body.classList.toggle('has-mcta', r.name === 'event' && !!EV[r.id] && EV[r.id].left > 0 && !(S.me && EV[r.id].ownerId === S.me.id));
  const m = $('#main'); m.innerHTML = `<div class="page">${html}</div>`;
  renderNav(); renderFooter();
  after(r);
  if (opts.scroll !== false) {
    const target = r.name === 'safety' && r.id ? $('#s-' + r.id) : null;
    if (target) target.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
  }
  if (opts.focus) m.focus({ preventScroll: true });
}
function pickQuery(q) {
  const out = {};
  ['q', 'city', 'when', 'cat', 'price', 'area', 'dist', 'sort', 'col'].forEach((k) => { if (q[k]) out[k] = q[k]; });
  return out;
}
function after(r) {
  onScroll(); resetSearch(); syncGlides();
  if (r.name === 'checkout') { tickHold(); S.cleanups.push(() => clearInterval(holdTimer)); }
  if (!reduceMotion && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((en) => en.forEach((x) => { if (x.isIntersecting) { x.target.classList.remove('pre'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach((el) => { if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add('pre'); io.observe(el); } });
    S.cleanups.push(() => io.disconnect());
  }
}
export function nav(path, opts = {}) {
  if (opts.replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  lastPath = location.pathname + location.search;
  render({ focus: true });
}
window.addEventListener('popstate', () => {
  const now = location.pathname + location.search;
  if (now === lastPath && location.pathname !== '/reset') return; // only the #fragment changed
  lastPath = now; render({ focus: true });
});
function onScroll() { const n = $('#nav'); if (n) n.classList.toggle('solid', window.scrollY > 10); }
window.addEventListener('scroll', onScroll, { passive: true });
