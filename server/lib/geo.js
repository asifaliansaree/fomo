'use strict';
// "Near me" uses approximate centre points kept in the `areas` collection, one document per area.
// Precise enough to rank plans by distance; not a substitute for a real geocoder.

/** { islamabad: { _city: [lat, lng], 'F-7': [lat, lng], … }, … } */
async function areaPoints(db) {
  const out = {};
  (await db.areas.list()).forEach((a) => { (out[a.city] = out[a.city] || {})[a.name] = [a.lat, a.lng]; });
  return out;
}

/** Best-known coordinates for a listing: an explicit pin, else its area, else its city centre. */
function coordsFor(points, city, area, lat, lng) {
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng, precise: true };
  const c = points[city] || {};
  const key = Object.keys(c).sort((a, b) => b.length - a.length).find((k) => k !== '_city' && String(area || '').toLowerCase().includes(k.toLowerCase()));
  const p = (key && c[key]) || c._city;
  return p ? { lat: p[0], lng: p[1], precise: false } : { lat: null, lng: null, precise: false };
}

/** Area names per city, for pickers. */
function areaList(points) {
  const out = {};
  Object.entries(points).forEach(([city, m]) => { out[city] = Object.keys(m).filter((k) => k !== '_city'); });
  return out;
}

module.exports = { areaPoints, coordsFor, areaList };
