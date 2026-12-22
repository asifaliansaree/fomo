/* What the app remembers while it is open (S), and lookups built from the data the server sent. */
import { offOf } from './time.js';
import { esc } from './util.js';
import { API } from './api.js';

export const FDEF = { q: '', city: 'all', when: 'any', cat: 'all', price: 'any', area: 'all', dist: 'any', sort: 'relevance', view: 'grid', col: null, limit: 12 };
export const VFDEF = { city: 'all', sport: 'all', off: 0, time: 'any', max: 'any', inout: 'any' };
export const S = {
  boot: null, me: null,
  city: localGet('city', null), // defaults to the first live city once data has loaded
  f: { ...FDEF }, vf: { ...VFDEF },
  av: {}, bw: {}, chat: {}, requests: {},
  bookings: null, hostOverview: null, hostEvents: null, adminQ: null, adminErr: null,
  hold: null, checkout: null, otp: null, hostBookings: null,
  loc: localGet('loc', null), // { lat, lng, label, ts } once the person shares or picks a location
  homeCat: 'all', evCat: 'all', tierPick: null,
  cq: '', ccat: 'all', ccity: 'all', csort: 'popular', calVenue: null,
  cleanups: [], route: { name: 'home', group: 'home' }
};
function localGet(k, d) { try { const v = localStorage.getItem('fomo:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
export function localSet(k, v) { try { localStorage.setItem('fomo:' + k, JSON.stringify(v)); } catch (e) { /* storage off */ } }

export let CAT = {}, EV = {}, VEN = {}, HOSTS = {}, CREWS = [];
function indexBoot() {
  const b = S.boot;
  CAT = {}; b.categories.forEach((c) => { CAT[c.id] = c; });
  EV = {}; b.events.forEach((e) => { e.off = offOf(e.ts); EV[e.id] = e; });
  VEN = {}; b.venues.forEach((v) => { VEN[v.id] = v; });
  HOSTS = b.hosts; CREWS = b.crews;
  S.me = b.me;
  if (S.city !== 'all' && !liveCities().some((c) => c.id === S.city)) S.city = (liveCities()[0] || { id: 'all' }).id;
  // The price slider spans what venues actually charge.
  const prices = b.venues.map((v) => v.price);
  VR.min = prices.length ? Math.floor(Math.min(...prices) / VR.step) * VR.step : 0;
  VR.max = Math.max(VR.min + VR.step, prices.length ? Math.ceil(Math.max(...prices) / VR.step) * VR.step : 0);
}
export const VR = { min: 0, max: 0, step: 500 };
export const liveCities = () => S.boot.cities.filter((c) => c.live);
export const cityNames = () => liveCities().map((c) => c.name).join(' and ');
export const allCities = () => (liveCities().length === 2 ? 'Both cities' : 'All cities');
export const cityPairs = () => [['all', allCities()]].concat(liveCities().map((c) => [c.id, c.name]));
export const cityOpts = (cur) => liveCities().map((c) => `<option value="${esc(c.id)}"${c.id === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
export const sportList = () => [...new Set(S.boot.venues.flatMap((v) => v.sports || []))].sort();
/** Search suggestions: what people are booking most, then what's on soonest. */
export const popularTerms = () => [...new Set(S.boot.events.slice().sort((a, b) => b.taken - a.taken || a.ts - b.ts).map((e) => e.word).concat(sportList().map((x) => x.toLowerCase())))].filter(Boolean).slice(0, 8);
export const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many || one + 's'}`;
export async function loadBoot() { S.boot = await API.get('/api/bootstrap'); indexBoot(); }
