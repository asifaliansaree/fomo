/* Dates and times, always in Pakistan Standard Time, plus small label helpers. */
import { HOSTS, S } from './state.js';

export const PKT = 5 * 3600e3, DAY = 864e5;
export const pk = (ts) => { const d = new Date(ts + PKT); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours() }; };
const T0 = (() => { const p = pk(Date.now()); return Date.UTC(p.y, p.m, p.d) - PKT; })();
export const dayStart = (off) => T0 + off * DAY;
export const offOf = (ts) => Math.floor((ts - T0) / DAY);
export const ymd = (ts) => { const p = pk(ts); return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
const TZ = 'Asia/Karachi';
export const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
export const fLong = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
export const fTime = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const fWd = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' });
export const fDm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
export const dayLabel = (ts) => { const o = offOf(ts); return o === 0 ? 'Today' : o === 1 ? 'Tomorrow' : fDay.format(ts); };
export const whenLine = (e) => `${dayLabel(e.ts)} · ${fTime.format(e.ts)}`;
export const hourLabel = (h) => { const x = h % 24; return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? 'AM' : 'PM'}`; };
export const pkr = (n) => 'PKR ' + Math.round(n).toLocaleString('en-US');
export const cityName = (id) => ((S.boot && S.boot.cities.find((c) => c.id === id)) || { name: 'All cities' }).name;
export const host = (id) => HOSTS[id] || { name: 'Organizer', verified: false, kind: 'Organizer', since: new Date().getFullYear(), bio: '' };
export const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
