'use strict';
/**
 * Turns a position into a place name ("G-9", "Saddar") with OpenStreetMap's Nominatim service.
 * Its rules (https://operations.osmfoundation.org/policies/nominatim/) allow one request a second for the whole app,
 * ask for caching and an identifying User-Agent, and need "© OpenStreetMap" shown. All of that is handled here and
 * in the location menu. The position is rounded to about 100 m first, and nothing about the person is sent.
 */
const GAP_MS = 1100, KEEP = 500, MAX_WAITING = 5;

function createPlaceNames({ url = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org', gapMs = GAP_MS } = {}) {
  const known = new Map();
  let last = Promise.resolve(), waiting = 0;

  async function ask(key) {
    const [lat, lon] = key.split(',');
    const res = await fetch(`${url}/reverse?${new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: '15', 'accept-language': 'en' })}`, {
      headers: { 'User-Agent': 'fomo-events-class-project/1.0' }, signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) throw new Error(`the place name service answered ${res.status}`);
    const a = (await res.json()).address || {};
    const name = [a.neighbourhood, a.suburb, a.quarter, a.village, a.town, a.city_district, a.city, a.county].find((v) => typeof v === 'string' && v);
    return name ? name.slice(0, 60) : null;
  }

  /** The place's name, or null when it can't be found. Never throws: a missing name must not break "Near me". */
  return async function placeName(lat, lng) {
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    if (known.has(key)) return known.get(key);
    if (waiting >= MAX_WAITING) return null;
    waiting++;
    const mine = last.then(() => (known.has(key) ? known.get(key) : ask(key)));
    last = mine.catch(() => {}).then(() => new Promise((r) => { setTimeout(r, gapMs).unref(); }));
    try {
      const name = await mine;
      if (known.size >= KEEP) known.delete(known.keys().next().value);
      known.set(key, name);
      return name;
    } catch (err) { console.error('[place]', err.message); return null; } finally { waiting--; }
  };
}

module.exports = { createPlaceNames };
