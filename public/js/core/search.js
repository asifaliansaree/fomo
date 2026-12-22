/* Matching, ranking and filtering events, including Roman Urdu words. */
import { CAT, S } from './state.js';
import { cityName, host, pk } from './time.js';
import { distOf } from './nearby.js';

export const tokens = (q) => String(q || '').toLowerCase().split(/[\s,]+/).filter((t) => t.length > 1);
export function textMatch(q, fields) { const ts = tokens(q); if (!ts.length) return true; const hay = fields.join(' ').toLowerCase(); return ts.every((t) => hay.includes(t)); }
function scoreEvent(e, ts) {
  let total = 0;
  for (const t of ts) {
    let s = 0;
    if (e.title.toLowerCase().includes(t)) s += 5;
    if (CAT[e.cat].terms.some((k) => k.startsWith(t) || t.startsWith(k)) || CAT[e.cat].name.toLowerCase().includes(t)) s += 3;
    if (`${e.tags.join(' ')} ${e.area} ${e.place} ${cityName(e.city)} ${e.word || ''}`.toLowerCase().includes(t)) s += 2;
    if (host(e.host).name.toLowerCase().includes(t)) s += 2;
    if (e.desc.toLowerCase().includes(t)) s += 1;
    if (!s) return 0;
    total += s;
  }
  return total;
}
export function rankEvents(list, q) {
  const ts = tokens(q); if (!ts.length) return list.slice();
  return list.map((e) => [e, scoreEvent(e, ts)]).filter((p) => p[1] > 0).sort((a, b) => b[1] - a[1] || a[0].ts - b[0].ts).map((p) => p[0]);
}
const weekendOffs = () => { const dow = pk(Date.now()).dow; if (dow === 0) return [0]; const sat = (6 - dow + 7) % 7; return [sat, sat + 1]; };
export const colById = (id) => S.boot.collections.find((c) => c.id === id);
export function colMatch(e, col) {
  const r = col.rule;
  if (r.type === 'dowAfter') return e.dow === r.dow && e.hour >= r.after;
  if (r.type === 'dowCats') return e.dow === r.dow && r.cats.includes(e.cat);
  if (r.type === 'dow') return e.dow === r.dow;
  if (r.type === 'maxPrice') return e.minPrice <= r.value;
  if (r.type === 'tag') return e.tags.includes(r.tag);
  return true;
}
export function filterEvents(f) {
  let list = S.boot.events.filter((e) => {
    if (f.city !== 'all' && e.city !== f.city) return false;
    if (f.cat !== 'all' && e.cat !== f.cat) return false;
    if (f.area !== 'all' && e.area !== f.area) return false;
    if (f.price === 'free' && !e.free) return false;
    if (f.price === 'paid' && e.free) return false;
    if (f.price === 'u2000' && e.minPrice > 2000) return false;
    if (f.when === 'today' && e.off !== 0) return false;
    if (f.when === 'tomorrow' && e.off !== 1) return false;
    if (f.when === 'weekend' && !weekendOffs().includes(e.off)) return false;
    if (f.when === 'week' && e.off > 6) return false;
    if (f.col) { const c = colById(f.col); if (c && !colMatch(e, c)) return false; }
    if (f.dist !== 'any' && S.loc && distOf(e) > +f.dist) return false;
    return true;
  });
  list = rankEvents(list, f.q);
  if (f.sort === 'date' || (f.sort === 'relevance' && !tokens(f.q).length) || (f.sort === 'near' && !S.loc)) list.sort((a, b) => a.ts - b.ts);
  if (f.sort === 'price') list.sort((a, b) => a.minPrice - b.minPrice || a.ts - b.ts);
  if (f.sort === 'near' && S.loc) list.sort((a, b) => distOf(a) - distOf(b) || a.ts - b.ts);
  return list;
}
