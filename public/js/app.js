/* fomo web app: a small single-page app that talks to the fomo API (see /server).
   Sections: utilities · API · state · components · views · router · actions · boot. */
(() => {
  'use strict';

  /* ================= Utilities ================= */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ================= API ================= */
  const API = {
    async req(method, url, body) {
      const opt = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
      if (method !== 'GET') opt.headers['X-Fomo-Client'] = 'web';
      if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
      let res;
      try { res = await fetch(url, opt); } catch (e) {
        throw { status: 0, code: 'network', message: 'Can’t reach the fomo server. Check it is running (npm start).' };
      }
      let data = null;
      try { data = await res.json(); } catch (e) { /* empty body */ }
      if (!res.ok) throw Object.assign({ status: res.status }, (data && data.error) || { code: 'http_' + res.status, message: `Something went wrong (${res.status}).` });
      return data;
    },
    get(u) { return this.req('GET', u); },
    post(u, b) { return this.req('POST', u, b || {}); },
    put(u, b) { return this.req('PUT', u, b || {}); },
    patch(u, b) { return this.req('PATCH', u, b || {}); },
    del(u) { return this.req('DELETE', u); }
  };

  /* ================= State ================= */
  const FDEF = { q: '', city: 'all', when: 'any', cat: 'all', price: 'any', area: 'all', dist: 'any', sort: 'relevance', view: 'grid', col: null, limit: 12 };
  const VFDEF = { city: 'all', sport: 'all', off: 0, time: 'any', max: 'any', inout: 'any' };
  const S = {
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
  function localSet(k, v) { try { localStorage.setItem('fomo:' + k, JSON.stringify(v)); } catch (e) { /* storage off */ } }

  let CAT = {}, EV = {}, VEN = {}, HOSTS = {}, CREWS = [];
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
  const VR = { min: 0, max: 0, step: 500 };
  const liveCities = () => S.boot.cities.filter((c) => c.live);
  const cityNames = () => liveCities().map((c) => c.name).join(' and ');
  const allCities = () => (liveCities().length === 2 ? 'Both cities' : 'All cities');
  const cityPairs = () => [['all', allCities()]].concat(liveCities().map((c) => [c.id, c.name]));
  const cityOpts = (cur) => liveCities().map((c) => `<option value="${esc(c.id)}"${c.id === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  const sportList = () => [...new Set(S.boot.venues.flatMap((v) => v.sports || []))].sort();
  /** Search suggestions: what people are booking most, then what's on soonest. */
  const popularTerms = () => [...new Set(S.boot.events.slice().sort((a, b) => b.taken - a.taken || a.ts - b.ts).map((e) => e.word).concat(sportList().map((x) => x.toLowerCase())))].filter(Boolean).slice(0, 8);
  const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many || one + 's'}`;
  async function loadBoot() { S.boot = await API.get('/api/bootstrap'); indexBoot(); }

  /* ================= Time (Pakistan Standard Time) ================= */
  const PKT = 5 * 3600e3, DAY = 864e5;
  const pk = (ts) => { const d = new Date(ts + PKT); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours() }; };
  const T0 = (() => { const p = pk(Date.now()); return Date.UTC(p.y, p.m, p.d) - PKT; })();
  const dayStart = (off) => T0 + off * DAY;
  const offOf = (ts) => Math.floor((ts - T0) / DAY);
  const ymd = (ts) => { const p = pk(ts); return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
  const TZ = 'Asia/Karachi';
  const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
  const fLong = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const fTime = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  const fWd = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' });
  const fDm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
  const dayLabel = (ts) => { const o = offOf(ts); return o === 0 ? 'Today' : o === 1 ? 'Tomorrow' : fDay.format(ts); };
  const whenLine = (e) => `${dayLabel(e.ts)} · ${fTime.format(e.ts)}`;
  const hourLabel = (h) => { const x = h % 24; return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? 'AM' : 'PM'}`; };
  const pkr = (n) => 'PKR ' + Math.round(n).toLocaleString('en-US');
  const cityName = (id) => ((S.boot && S.boot.cities.find((c) => c.id === id)) || { name: 'All cities' }).name;
  const host = (id) => HOSTS[id] || { name: 'Organizer', verified: false, kind: 'Organizer', since: new Date().getFullYear(), bio: '' };
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  /* ================= Near me ================= */
  /** Straight-line distance in km (haversine). Good enough to rank plans across the twin cities. */
  function km(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const distOf = (x) => (S.loc && x && Number.isFinite(x.lat) ? km(S.loc, x) : null);
  const fmtKm = (d) => (d == null ? '' : d < 1 ? `${Math.max(100, Math.round(d * 10) * 100)} m away` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km away`);
  const distTag = (x) => { const d = distOf(x); return d == null ? '' : `<span class="dist">${ic('pin')}${fmtKm(d)}</span>`; };
  /** The closest known area to a point, used as a friendly label ("near F-7"). */
  function nearestArea(p) {
    let best = null;
    Object.values(S.boot.areaPoints || {}).forEach((m) => Object.entries(m).forEach(([name, ll]) => {
      if (name === '_city') return;
      const d = km(p, { lat: ll[0], lng: ll[1] });
      if (!best || d < best.d) best = { name, d };
    }));
    return best && best.d < 25 ? best.name : null;
  }
  function setLoc(loc) {
    S.loc = loc; localSet('loc', loc);
    if (loc) { S.f.sort = 'near'; }
    else { if (S.f.sort === 'near') S.f.sort = 'relevance'; S.f.dist = 'any'; }
  }
  /** Asks the browser for the person's position. Nothing is sent to the server; it stays in this browser. */
  function askLocation(btn) {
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
  function openAreaPicker() {
    const pts = S.boot.areaPoints || {};
    openLayer(`<div class="overlay-in"><div class="row-wrap" style="justify-content:space-between;margin-bottom:8px"><p class="eyebrow">Where are you?</p><button class="icon-btn" data-act="layer-close" aria-label="Close">${ic('x')}</button></div>
      <h2 class="display h-md" style="margin-bottom:8px">Pick your <em>area.</em></h2><p class="muted" style="margin:0 0 18px">We’ll sort plans by how close they are. This stays in your browser.</p>
      <button class="btn btn-primary" data-act="loc-ask" style="margin-bottom:22px">${ic('pin')}Use my current location</button>
      ${Object.keys(pts).map((city) => `<div class="sr-group"><p class="eyebrow" style="margin-bottom:10px">${esc(cityName(city))}</p><div class="row-wrap">${Object.keys(pts[city]).filter((a) => a !== '_city').map((a) => `<button class="chip" data-act="loc-area" data-city="${city}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`).join('')}</div>`, 'overlay');
  }
  const locLabel = () => (S.loc ? S.loc.label.replace(/^near /, '') : '');
  const crewById = (id) => CREWS.find((c) => c.id === id);
  const isJoined = (id) => !!(S.me && S.me.joined.includes(id));
  const isRequested = (id) => !!(S.me && S.me.requested.includes(id));
  /** The founder answers join requests; the admin does it for sample crews, which have no owner account. */
  const canManageCrew = (c) => !!(S.me && c && c.visibility === 'Members approve' && (c.ownerId ? c.ownerId === S.me.id : S.me.role === 'admin'));
  const isSaved = (id) => !!(S.me && S.me.saved.includes(id));

  /* ================= Icons ================= */
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.5 3.8 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.2 0 5.4 3 4.2 6.6-1.7 4.8-9.2 9.4-9.2 9.4z"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.4-4.6"/>',
    shieldQ: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="M12 8v4.5M12 15.5v.3"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    menu: '<path d="M4 8h16M4 16h16"/>',
    user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.3-3.8 4.2-5.5 7.5-5.5s6.2 1.7 7.5 5.5"/>',
    users: '<circle cx="9" cy="9" r="3.5"/><path d="M2.5 19.5c.9-3 3.4-4.5 6.5-4.5s5.6 1.5 6.5 4.5"/><path d="M15.5 5.6a3.5 3.5 0 0 1 0 6.8M18 15.2c1.7.6 2.9 2 3.5 4.3"/>',
    ticket: '<path d="M3.5 8.5V6h17v2.5a2.5 2.5 0 0 0 0 5V18h-17v-2.5a2.5 2.5 0 0 0 0-5z"/><path d="M14 6v12" stroke-dasharray="2 2.5"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    chat: '<path d="M4.5 18.5V6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8z"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.8-4.4 4.2 1.1 6-5.5-3-5.5 3 1.1-6L3.2 9.4l6.1-.8z" fill="currentColor" stroke="none"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.4"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 16.8v.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    chev: '<path d="m7 10 5 5 5-5"/>',
    share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4"/>',
    refund: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5"/>',
    money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
    logout: '<path d="M14 4h4.5a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    all: '<circle cx="12" cy="12" r="8"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    sports: '<circle cx="10" cy="9" r="6"/><path d="m14.5 13.5 5.5 5.5"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    art: '<path d="M14.5 4.5 19.5 9.5 11 18l-5-5z"/><path d="M6 13c-2 0-3 1.5-3 3.5S2.5 20 2 20c3 0 6-1 6-4"/>',
    learning: '<path d="M3 5.5C5.5 4.5 9 4.5 12 6.5c3-2 6.5-2 9-1V19c-2.5-1-6-1-9 1-3-2-6.5-2-9-1z"/><path d="M12 6.5V20"/>',
    outdoors: '<path d="m2 19 6.5-11 4 6.5 2.5-3.5L22 19z"/>',
    culture: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M9 7c0-1.5 1-1.5 1-3M14 7c0-1.5 1-1.5 1-3"/>',
    family: '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="9" r="2.2"/><path d="M3 20c.6-3.6 2.4-5.5 5-5.5s4.4 1.9 5 5.5M14 20c.4-2.6 1.4-4 3-4s2.6 1.4 3 4"/>',
    community: '<circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M2 20c.8-3 2.6-4.5 5-4.5s4.2 1.5 5 4.5M12 20c.8-3 2.6-4.5 5-4.5s4.2 1.5 5 4.5"/>'
  };
  const ic = (n, cls) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${ICONS[n] || ''}</svg>`;
  const wordmark = () => '<span class="wordmark">fomo<i aria-hidden="true"></i></span>';

  /* ================= Components ================= */
  function aura(cat, seed, word, extra = '', style = '') {
    const r = rng(hash(String(seed || cat)));
    const v = () => `${Math.round(10 + r() * 80)}%`;
    return `<div class="aura a-${cat} ${extra}" style="--x1:${v()};--y1:${v()};--x2:${v()};--y2:${v()};--x3:${v()};--y3:${v()};${style}" aria-hidden="true">${word ? `<span class="word">${esc(word)}</span>` : ''}</div>`;
  }
  function avatarBg(name) {
    const pal = [['#5B3DF5', '#FF4FA3'], ['#1D3FD6', '#00D4C0'], ['#FF7A1A', '#FF4F6E'], ['#0E5E4C', '#FFC65C'], ['#4B2A9E', '#FF9EC7']];
    const p = pal[hash(String(name)) % pal.length];
    return `linear-gradient(135deg, ${p[0]}, ${p[1]})`;
  }
  /** Initials of real people who chose to be shown. Nothing is drawn when there is nobody to show. */
  function faces(list, n = 3) {
    if (!list || !list.length) return '';
    return `<span class="faces" aria-hidden="true">${list.slice(0, n).map((x, i) => `<span style="background:${avatarBg(x + i)}">${esc(x)}</span>`).join('')}</span>`;
  }
  function vbadge(hid, compact) {
    const h = typeof hid === 'string' ? host(hid) : hid;
    return h.verified ? `<span class="vbadge">${ic('shield')}${compact ? 'Verified' : 'Verified host'}</span>` : `<span class="vbadge pending">${ic('shieldQ')}Not yet verified</span>`;
  }
  const priceLabel = (e) => (e.free ? '<span class="price free">Free</span>' : `<span class="price num">${e.tiers.length > 1 ? 'From ' : ''}${pkr(e.minPrice)} <small>/ person</small></span>`);
  function spotsLabel(e) {
    if (e.left === 0) return '<span class="spots" style="color:var(--red)">Sold out</span>';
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
  const saveBtn = (id) => { const on = isSaved(id); return `<button class="save" data-act="save" data-id="${id}" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save for later'}">${ic('heart')}</button>`; };
  const goingText = (e) => (e.taken ? `${e.taken.toLocaleString('en-US')} going` : 'Be the first');
  const going = (e) => `<span class="going">${faces(e.going, 3)}${goingText(e)}</span>`;

  function eventCard(e, variant) {
    const h = host(e.host);
    if (variant === 'wide') {
      return `<article class="ecard wide"><a class="art" href="/events/${e.id}" tabindex="-1" aria-hidden="true" style="display:block">${aura(e.cat, e.id + 'w', e.word)}</a>
        <div class="stack" style="gap:14px"><p class="eyebrow"><b>${esc(CAT[e.cat].name)}</b> · ${whenLine(e)}</p><h3><a href="/events/${e.id}">${esc(e.title)}</a></h3><p class="muted" style="margin:0">${esc(e.desc)}</p>
        <div class="row-wrap" style="gap:16px">${priceLabel(e)}${vbadge(e.host)}${going(e)}</div>
        <div class="row-wrap"><a class="btn btn-primary btn-sm" href="/events/${e.id}">${e.free ? 'RSVP' : 'Reserve a spot'} <span class="arr">→</span></a>${saveBtn(e.id)}</div></div></article>`;
    }
    if (variant === 'list') {
      return `<article class="ecard list"><a class="art" href="/events/${e.id}" tabindex="-1" aria-hidden="true">${aura(e.cat, e.id, '')}</a><div style="min-width:0"><p class="eyebrow">${esc(CAT[e.cat].short)} · ${whenLine(e)}</p><h3 style="margin-top:4px"><a href="/events/${e.id}">${esc(e.title)}</a></h3><p class="meta">${esc(e.place)}${S.loc ? ' · ' + distTag(e) : ''}</p></div><div class="side stack" style="gap:6px;align-items:flex-end">${priceLabel(e)}${spotsLabel(e)}</div></article>`;
    }
    return `<article class="ecard"><div class="art">${aura(e.cat, e.id, e.word)}</div>
      <div class="over"><span class="tag tag-glass">${esc(cardBadge(e))}</span>${saveBtn(e.id)}</div>
      <div class="row1"><h3><a href="/events/${e.id}">${esc(e.title)}</a></h3>${h.rating ? `<span class="going" style="color:var(--ink);font-weight:500">${ic('star').replace('<svg', '<svg style="width:13px;height:13px"')}${h.rating.toFixed(1)}</span>` : ''}</div>
      <p class="meta">${esc(e.area)} · ${whenLine(e)}</p>${S.loc ? `<p class="meta" style="margin-top:-4px">${distTag(e)}</p>` : ''}
      <div class="foot">${priceLabel(e)}${going(e)}</div></article>`;
  }
  function crewRow(c) {
    const joined = isJoined(c.id);
    const next = c.events.map((id) => EV[id]).filter(Boolean)[0];
    return `<div class="crew-row">${aura(c.cat, c.id, '')}<div style="min-width:0"><b><a href="/crews/${c.id}">${esc(c.name)}</a></b><div class="sub">${faces(c.faces, 4)}<span class="num">${plural(c.members, 'member')}</span>${next ? `<span>·</span><span>Next: ${esc(dayLabel(next.ts))}</span>` : ''}</div></div>
      <button class="btn btn-sm ${joined ? 'btn-ink' : 'btn-ghost'}" data-act="${joined || isRequested(c.id) ? 'leave' : 'join'}" data-crew="${c.id}" aria-pressed="${joined}">${joined ? 'Joined' : isRequested(c.id) ? 'Requested' : c.visibility === 'Members approve' ? 'Ask to join' : 'Join'}</button></div>`;
  }
  function crewCard(c) {
    const joined = isJoined(c.id);
    const next = c.events.map((id) => EV[id]).filter(Boolean)[0];
    return `<article class="ccard"><div class="art">${aura(c.cat, c.id + 'c', c.word)}</div><div class="cbody">
      <div class="row-wrap" style="gap:6px"><span class="tag">${esc(CAT[c.cat].short)}</span>${c.status === 'pending' ? '<span class="tag tag-warn">In review</span>' : ''}${joined ? '<span class="tag tag-ink">Joined</span>' : isRequested(c.id) ? '<span class="tag tag-violet">Requested</span>' : ''}</div>
      <h3><a href="/crews/${c.id}">${esc(c.name)}</a></h3><p>${esc(c.desc)}</p>
      <p style="font-size:13.5px;color:var(--ink)">${next ? `Next: ${esc(next.title)}, ${dayLabel(next.ts)}` : '<span class="muted">No upcoming plans yet</span>'}</p>
      <div class="cfoot"><span class="row-wrap" style="gap:8px">${faces(c.faces, 3)}<span class="muted num">${plural(c.members, 'member')}</span></span><span class="muted">${esc(cityName(c.city))}</span></div></div></article>`;
  }
  function slotState(v, ci, off, h) {
    const a = S.av[ymd(dayStart(off))];
    if (!a || !a.venues[v.id]) return 'unknown';
    const vv = a.venues[v.id];
    return (vv.courts[ci] || [])[h - vv.open] || 'past';
  }
  const slotPrice = (v, h) => (h >= 17 ? v.peak : v.price);
  function venueOpenCount(v, off) { let n = 0; v.courts.forEach((_, ci) => { for (let h = v.open; h < v.close; h++) if (slotState(v, ci, off, h) === 'open') n++; }); return n; }
  function venueCard(v) {
    const off = S.vf.off || 0;
    let dots = '';
    for (let h = 17; h < 23; h++) dots += `<i class="${slotState(v, 0, off, h) === 'open' ? 'on' : ''}"></i>`;
    return `<article class="vcard"><div class="art">${aura('sports', v.id, v.sport.toLowerCase())}</div>
      <div class="over"><span class="tag tag-glass">${esc(v.indoor ? 'Indoor' : 'Outdoor')}</span>${v.verified ? `<span class="tag tag-glass">${ic('shield')}Verified</span>` : ''}</div>
      <div><p class="eyebrow">${esc(v.area)}, ${esc(cityName(v.city))}${v.rating ? ` · ★ ${v.rating.toFixed(1)}` : ''}${S.loc ? ` · <b>${fmtKm(distOf(v))}</b>` : ''}</p><h3 style="margin-top:4px"><a href="/venues/${v.id}">${esc(v.name)}</a></h3></div>
      <div class="fac">${v.facilities.slice(0, 3).map((f) => `<span>${esc(f)}</span>`).join('')}</div>
      <div class="row-wrap" style="justify-content:space-between"><span class="price num">${pkr(v.price)} <small>/ hour</small></span><span class="row-wrap" style="gap:8px;font-size:12px" title="Evening slots, 5 PM to 11 PM"><span class="avail-dots" aria-hidden="true">${dots}</span><span class="muted num">${venueOpenCount(v, off)} open</span></span></div>
      <a class="btn btn-ghost btn-sm" href="/venues/${v.id}">Check availability <span class="arr">→</span></a></article>`;
  }
  const secHead = (title, sub, link) => `<div class="sec-head reveal"><div><h2 class="display h-lg">${title}</h2>${sub ? `<p class="lede">${sub}</p>` : ''}</div>${link || ''}</div>`;
  function mapPlate(label) {
    let s = 0; for (let i = 0; i < label.length; i++) s += label.charCodeAt(i);
    let roads = '';
    for (let k = 0; k < 7; k++) {
      roads += `<line x1="${k * 120 + (s % 40)}" y1="0" x2="${k * 120 + (s % 40) - 60}" y2="200" stroke="#E3DFD8" stroke-width="${k % 3 === 0 ? 7 : 3}"/>`;
      roads += `<line x1="0" y1="${k * 36 + (s % 20)}" x2="800" y2="${k * 36 + (s % 20) + 20}" stroke="#ECE9E3" stroke-width="${k % 2 ? 3 : 5}"/>`;
    }
    return `<div class="mapplate" role="img" aria-label="Map of ${esc(label)}"><svg viewBox="0 0 800 200" preserveAspectRatio="xMidYMid slice"><rect width="800" height="200" fill="#F7F5F1"/><path d="M0 150 C 200 120, 300 190, 520 150 S 800 130, 800 130 V200 H0z" fill="#E6F2EA"/>${roads}<circle cx="400" cy="96" r="30" fill="rgba(91,61,245,.15)"/><circle cx="400" cy="96" r="9" fill="#5B3DF5"/><text x="420" y="80" fill="#0E0E11" font-family="Geist, sans-serif" font-size="18" font-weight="600">${esc(label)}</text></svg></div>`;
  }
  function qrSVG(seed) {
    const n = 25; let cells = ''; let h = hash(seed);
    const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#0E0E11"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#0E0E11"/>`;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
      h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      if ((h >>> 16) % 100 < 46) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
    }
    return `<svg viewBox="0 0 25 25" shape-rendering="crispEdges" role="img" aria-label="Ticket code pattern (demo, not a scannable QR)"><g fill="#0E0E11">${cells}</g>${finder(0, 0)}${finder(18, 0)}${finder(0, 18)}</svg>`;
  }
  function field(id, label, input, cls = '', hint = '') {
    return `<div class="${cls}"><label class="flabel" for="${id}">${label}</label>${input}<div class="fhint" id="${id}-msg" data-hint="${esc(hint)}">${esc(hint)}</div></div>`;
  }
  const alertBox = (kind, icon, html) => `<div class="alert ${kind}">${ic(icon)}<span>${html}</span></div>`;

  /* ================= Search ================= */
  const tokens = (q) => String(q || '').toLowerCase().split(/[\s,]+/).filter((t) => t.length > 1);
  function textMatch(q, fields) { const ts = tokens(q); if (!ts.length) return true; const hay = fields.join(' ').toLowerCase(); return ts.every((t) => hay.includes(t)); }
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
  function rankEvents(list, q) {
    const ts = tokens(q); if (!ts.length) return list.slice();
    return list.map((e) => [e, scoreEvent(e, ts)]).filter((p) => p[1] > 0).sort((a, b) => b[1] - a[1] || a[0].ts - b[0].ts).map((p) => p[0]);
  }
  const weekendOffs = () => { const dow = pk(Date.now()).dow; if (dow === 0) return [0]; const sat = (6 - dow + 7) % 7; return [sat, sat + 1]; };
  const colById = (id) => S.boot.collections.find((c) => c.id === id);
  function colMatch(e, col) {
    const r = col.rule;
    if (r.type === 'dowAfter') return e.dow === r.dow && e.hour >= r.after;
    if (r.type === 'dowCats') return e.dow === r.dow && r.cats.includes(e.cat);
    if (r.type === 'dow') return e.dow === r.dow;
    if (r.type === 'maxPrice') return e.minPrice <= r.value;
    if (r.type === 'tag') return e.tags.includes(r.tag);
    return true;
  }
  function filterEvents(f) {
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

  /* ================= Shell ================= */
  function renderNav() {
    const g = S.route.group;
    const links = [['/discover', 'Explore', 'discover'], ['/events', 'Events', 'events'], ['/crews', 'Crews', 'crews'], ['/venues', 'Venues', 'venues']]
      .map(([href, label, grp]) => `<a href="${href}"${g === grp ? ' aria-current="page"' : ''}>${label}</a>`).join('');
    const list = `<a class="btn btn-primary btn-sm hide-sm magnet" href="/host/create"><span class="mag">${ic('plus')}List your event</span></a>`;
    const right = S.me
      ? `${list}<div class="rel"><button class="avatar" style="background:${avatarBg(S.me.name)}" data-act="profile-menu" aria-haspopup="true" aria-expanded="false" aria-label="Your account">${esc(initials(S.me.name))}</button></div>`
      : `${list}<a class="btn btn-ghost btn-sm hide-md" href="/login">Log in</a><a class="btn btn-ink btn-sm hide-sm" href="/signup">Sign up</a>`;
    const near = `<div class="rel"><button class="near-btn${S.loc ? ' on' : ''}" data-act="${S.loc ? 'loc-menu' : 'loc-ask'}" aria-haspopup="${S.loc ? 'true' : 'false'}" aria-expanded="false" title="${S.loc ? 'Sorting by distance from ' + esc(locLabel()) : 'Show plans near me'}">${ic('pin')}<span class="hide-sm">${S.loc ? esc(locLabel()) : 'Near me'}</span></button></div>`;
    $('#nav').innerHTML = `<div class="wrap nav-in"><a class="logo" href="/" aria-label="fomo home">${wordmark()}</a>
      <nav class="nav-links" aria-label="Main" data-glide="nav">${links}</nav>
      <div class="nav-right">${near}<div class="rel hide-md"><button class="city-btn" data-act="city-menu" aria-haspopup="true" aria-expanded="false"><span class="dot" aria-hidden="true"></span><span class="sr">City: </span>${esc(cityName(S.city))}${ic('chev')}</button></div>
      <div class="sx" id="sx"><button class="icon-btn sx-btn" data-act="search-open" aria-label="Search (press /)" aria-expanded="false">${ic('search')}</button></div>${right}
      <button class="icon-btn burger" data-act="menu-open" aria-label="Open menu">${ic('menu')}</button></div></div>`;
    const items = [['/discover', 'Explore', 'compass', 'discover'], ['/crews', 'Crews', 'users', 'crews'], ['/host/create', 'List', 'plus', 'host'], ['/account/bookings', 'My plans', 'ticket', 'bookings'], ['/account', 'Profile', 'user', 'profile']];
    $('#bnav').innerHTML = items.map(([href, label, icon, key]) => {
      const cur = g === key || (key === 'bookings' && S.route.name === 'account' && S.route.id === 'bookings') || (key === 'profile' && S.route.name === 'account' && S.route.id !== 'bookings');
      return `<a href="${href}"${cur ? ' aria-current="page"' : ''}>${ic(icon)}${label}</a>`;
    }).join('');
  }
  function renderFooter() {
    $('#footer').innerHTML = `<div class="wrap"><div class="foot-grid"><div class="foot-brand"><a class="logo" href="/" aria-label="fomo home">${wordmark()}</a><p class="muted" style="max-width:38ch;margin:14px 0 0">Your city. Your people. Your next story. Launching in ${esc(cityNames())}.</p>
      <form class="news" data-form="newsletter" novalidate><label for="newsEmail" class="sr">Email for the weekly edit</label><input id="newsEmail" name="email" class="field" type="email" placeholder="you@example.com" autocomplete="email"><button class="btn btn-ink btn-sm" type="submit">Subscribe</button></form><div id="newsMsg" class="fhint" aria-live="polite">One email on Thursdays with the weekend’s best plans.</div></div>
      <div><h4>Explore</h4><ul><li><a href="/discover">Explore</a></li><li><a href="/events">Events</a></li><li><a href="/crews">Crews</a></li><li><a href="/venues">Venues</a></li><li><a href="/collections/under-2000">Under PKR 2,000</a></li></ul></div>
      <div><h4>Host on fomo</h4><ul><li><a href="/host/create">List your event</a></li><li><a href="/host">Your hosting</a></li><li><a href="/host/guests">Guests and payments</a></li><li><a href="/host/venue">List your venue</a></li><li><a href="/crews/new">Start a crew</a></li>${S.me && S.me.role === 'admin' ? '<li><a href="/admin">Admin console</a></li>' : ''}</ul></div>
      <div><h4>Help</h4><ul><li><a href="/safety">How fomo keeps you safer</a></li><li><a href="/safety/refunds">Refunds and cancellations</a></li><li><a href="/safety/rules">What can be listed</a></li><li><a href="/help">FAQ</a></li></ul>
      <h4 style="margin-top:24px">City</h4><div class="row-wrap">${S.boot.cities.map((c) => `<button class="chip" ${c.live ? `data-act="set-city" data-city="${c.id}" aria-pressed="${S.city === c.id}"` : 'disabled title="Coming soon" style="opacity:.5;cursor:not-allowed"'}>${esc(c.name)}${c.live ? '' : ' · soon'}</button>`).join('')}</div></div></div>
      <div class="giant" aria-hidden="true">show up.</div>
      <div class="foot-bottom"><span>© ${new Date().getFullYear()} fomo · Times in Pakistan Standard Time · Prices in PKR</span><span>fomo never handles money: guests pay hosts directly</span></div></div>`;
  }
  function toast(msg, icon = 'check', kind = '') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.innerHTML = ic(icon) + `<span>${esc(msg)}</span>`;
    $('#toasts').appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, 3000);
  }
  const toastErr = (err) => toast(err && err.message ? err.message : 'Something went wrong.', 'alert', 'err');

  let openMenu = null;
  function closeMenu() {
    if (!openMenu) return null;
    const m = openMenu.menu;
    // Origin-aware close: shrink back into the button that opened it.
    if (reduceMotion || !m.isConnected) m.remove(); else { m.classList.add('out'); m.removeAttribute('role'); setTimeout(() => m.remove(), 150); }
    openMenu.btn.setAttribute('aria-expanded', 'false'); const b = openMenu.btn; openMenu = null; return b;
  }
  function toggleMenu(btn, html) {
    const was = openMenu && openMenu.btn === btn; const prev = closeMenu();
    if (was) { if (prev) prev.focus(); return; }
    const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu'); m.innerHTML = html;
    btn.parentNode.appendChild(m); btn.setAttribute('aria-expanded', 'true'); openMenu = { btn, menu: m };
    // Origin-aware open: grow from the centre of the button that was clicked, not from nowhere.
    // Layout offsets (both share the .rel parent), because the menu's rect is already scaled by its entry animation.
    m.style.setProperty('--ox', `${Math.round(btn.offsetLeft + btn.offsetWidth / 2 - m.offsetLeft)}px`);
    m.style.setProperty('--oy', `${Math.round(btn.offsetTop + btn.offsetHeight / 2 - m.offsetTop)}px`);
    const first = $('button:not([disabled]), a', m); if (first) first.focus();
  }
  let layerReturn = null;
  function openLayer(html, cls) { layerReturn = document.activeElement; $('#layer').innerHTML = `<div class="${cls}" role="dialog" aria-modal="true">${html}</div>`; document.body.style.overflow = 'hidden'; }
  function closeLayer() { const l = $('#layer'); if (!l.innerHTML) return; l.innerHTML = ''; document.body.style.overflow = ''; if (layerReturn && layerReturn.focus) layerReturn.focus(); layerReturn = null; }
  function openSearch() {
    openLayer(`<div class="overlay-in"><div class="row-wrap" style="justify-content:space-between;margin-bottom:8px"><p class="eyebrow">Search in English or Roman Urdu</p><button class="icon-btn" data-act="layer-close" aria-label="Close search">${ic('x')}</button></div>
      <form data-form="search-overlay" role="search"><label for="ovq" class="sr">Search events, crews and venues</label><input id="ovq" class="big-input" placeholder="Try padel, qawwali, khel" autocomplete="off"></form><div id="ovres">${searchResultsHTML('')}</div></div>`, 'overlay');
    const i = $('#ovq'); i.focus();
    i.addEventListener('input', () => { $('#ovres').innerHTML = searchResultsHTML(i.value); });
  }
  function searchResultsHTML(q) {
    q = q.trim();
    if (!q) return `<div class="sr-group"><p class="eyebrow" style="margin-bottom:12px">Popular right now</p><div class="row-wrap">${popularTerms().map((t) => `<button class="chip" data-act="ov-term" data-term="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
    const evs = rankEvents(S.boot.events, q).slice(0, 5);
    const cr = CREWS.filter((c) => textMatch(q, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms])).slice(0, 3);
    const vs = S.boot.venues.filter((v) => textMatch(q, [v.name, v.sport, v.area, cityName(v.city), ...v.facilities])).slice(0, 3);
    let out = '';
    if (evs.length) out += `<div class="sr-group"><p class="eyebrow" style="margin-bottom:8px">Events</p>${evs.map((e) => `<a class="sr-item" href="/events/${e.id}">${aura(e.cat, e.id, '')}<span><b style="font-weight:600">${esc(e.title)}</b><br><span class="muted" style="font-size:13px">${whenLine(e)} · ${esc(e.area)}</span></span></a>`).join('')}</div>`;
    if (cr.length) out += `<div class="sr-group"><p class="eyebrow" style="margin-bottom:8px">Crews</p>${cr.map((c) => `<a class="sr-item" href="/crews/${c.id}">${aura(c.cat, c.id, '')}<span><b style="font-weight:600">${esc(c.name)}</b><br><span class="muted" style="font-size:13px">${plural(c.members, 'member')}</span></span></a>`).join('')}</div>`;
    if (vs.length) out += `<div class="sr-group"><p class="eyebrow" style="margin-bottom:8px">Venues</p>${vs.map((v) => `<a class="sr-item" href="/venues/${v.id}">${aura('sports', v.id, '')}<span><b style="font-weight:600">${esc(v.name)}</b><br><span class="muted" style="font-size:13px">${esc(v.sport)} · ${pkr(v.price)}/hr</span></span></a>`).join('')}</div>`;
    if (!out) return `<div class="sr-group"><p class="h-sm">Nothing matches “${esc(q)}” yet.</p><p class="muted">Try a broader word, or <a class="link" href="/crews/new">start a crew</a> for it.</p></div>`;
    return out + `<div class="sr-group"><a class="btn btn-ghost btn-sm" href="/discover?q=${encodeURIComponent(q)}">See all results for “${esc(q)}” <span class="arr">→</span></a></div>`;
  }

  /* ================= Motion: micro-interactions =================
     Toggle squash and the menu/skeleton/progress looks are mostly CSS; this section holds the parts that need measuring or timing.
     Everything here steps aside when the person prefers reduced motion. */
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* Tab pill glide: one ink pill per [data-glide] group. The edge in the direction of travel moves first; the back edge catches up. */
  const GLIDE = {};
  function syncGlides(animate = true) { $$('[data-glide]').forEach((box) => glide(box, animate)); }
  function glide(box, animate) {
    const key = box.dataset.glide;
    const cur = $(':scope > [aria-current="page"], :scope > [aria-selected="true"], :scope > [aria-pressed="true"]', box);
    let pill = $(':scope > .glide', box);
    if (!pill) { pill = document.createElement('span'); pill.className = 'glide'; pill.setAttribute('aria-hidden', 'true'); box.prepend(pill); }
    box.classList.add('has-glide');
    pill.classList.remove('go-l', 'go-r');
    if (!cur || !cur.offsetWidth) { pill.style.opacity = '0'; GLIDE[key] = null; return; }
    const to = { l: cur.offsetLeft, r: box.clientWidth - cur.offsetLeft - cur.offsetWidth, t: cur.offsetTop, h: cur.offsetHeight, rt: renderToken };
    const from = GLIDE[key]; GLIDE[key] = to;
    const place = (p) => { pill.style.left = p.l + 'px'; pill.style.right = p.r + 'px'; pill.style.top = p.t + 'px'; pill.style.height = p.h + 'px'; };
    // Only glide from where the pill just was (this render or the one before), never from a stale visit.
    const fresh = from && to.rt - from.rt <= 1 && (from.l !== to.l || from.r !== to.r);
    if (!animate || reduceMotion || !fresh) { place(to); pill.style.opacity = '1'; return; }
    place(from); pill.style.opacity = '1';
    void pill.offsetWidth; // commit the start position before moving
    pill.classList.add(to.l > from.l ? 'go-r' : 'go-l');
    place(to);
  }
  window.addEventListener('resize', () => syncGlides(false));

  /* Magnetic button: within reach of the cursor the button leans toward it, and its label leans further. */
  let magPt = null, magRaf = 0;
  function magnetFrame() {
    magRaf = 0;
    $$('.magnet').forEach((el) => {
      const r = el.getBoundingClientRect(), m = el._mag || { x: 0, y: 0 };
      const cx = r.left - m.x + r.width / 2, cy = r.top - m.y + r.height / 2, pad = 30;
      const near = magPt && !el.disabled && Math.abs(magPt.x - cx) < r.width / 2 + pad && Math.abs(magPt.y - cy) < r.height / 2 + pad;
      if (!near) {
        if (el._mag) { el._mag = null; el.classList.remove('is-near'); ['--mx', '--my', '--lx', '--ly'].forEach((k) => el.style.removeProperty(k)); }
        return;
      }
      const dx = (magPt.x - cx) / (r.width / 2 + pad), dy = (magPt.y - cy) / (r.height / 2 + pad);
      el._mag = { x: dx * 7, y: dy * 6 };
      el.classList.add('is-near');
      el.style.setProperty('--mx', el._mag.x.toFixed(2) + 'px'); el.style.setProperty('--my', el._mag.y.toFixed(2) + 'px');
      el.style.setProperty('--lx', (dx * 5).toFixed(2) + 'px'); el.style.setProperty('--ly', (dy * 3).toFixed(2) + 'px');
    });
  }
  if (finePointer && !reduceMotion) {
    document.addEventListener('pointermove', (e) => { magPt = { x: e.clientX, y: e.clientY }; if (!magRaf) magRaf = requestAnimationFrame(magnetFrame); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { magPt = null; if (!magRaf) magRaf = requestAnimationFrame(magnetFrame); });
  }

  /* Search expand: the nav's search icon unrolls into a field, and the magnifier slides aside to the field's left edge. */
  let sxOpen = false;
  function expandSearch() {
    const box = $('#sx'); if (!box || sxOpen) { const i = $('#sxq'); if (i) i.focus(); return; }
    sxOpen = true;
    box.insertAdjacentHTML('beforeend', `<form class="sx-field" data-form="search-inline" role="search"><span class="sx-ic" aria-hidden="true">${ic('search')}</span>
      <label for="sxq" class="sr">Search events, crews and venues</label><input id="sxq" placeholder="Try padel, qawwali, khel" autocomplete="off" aria-controls="sxres">
      <button type="button" class="sx-x" data-act="search-collapse" aria-label="Close search">${ic('x')}</button></form><div class="menu sx-res" id="sxres" hidden></div>`);
    $('.sx-btn', box).setAttribute('aria-expanded', 'true');
    const input = $('#sxq'), res = $('#sxres');
    input.addEventListener('input', () => { res.hidden = false; res.innerHTML = searchResultsHTML(input.value); });
    input.addEventListener('focus', () => { res.hidden = false; res.innerHTML = searchResultsHTML(input.value); }, { once: true });
    requestAnimationFrame(() => { box.classList.add('open'); input.focus({ preventScroll: true }); });
  }
  function collapseSearch(refocus) {
    const box = $('#sx'); sxOpen = false; if (!box) return;
    box.classList.remove('open');
    const res = $('#sxres'); if (res) res.hidden = true;
    const btn = $('.sx-btn', box); if (btn) { btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus({ preventScroll: true }); }
    setTimeout(() => { if (!sxOpen) $$('.sx-field, .sx-res', box).forEach((x) => x.remove()); }, reduceMotion ? 0 : 420);
  }

  /* Hold to confirm: the fill grows while held; let go early and it drains back. Only a full hold runs the action. */
  let holding = null;
  function holdStart(btn) {
    if (holding || btn.disabled) return;
    const ms = +btn.dataset.hold || 1200;
    btn.style.setProperty('--hold', ms + 'ms'); btn.classList.add('holding');
    holding = { btn, timer: setTimeout(() => { const b = holding && holding.btn; holding = null; if (!b || !b.isConnected) return; b.classList.remove('holding'); b.classList.add('held'); const fn = ACT[b.dataset.act]; if (fn) fn(b); }, ms) };
  }
  function holdEnd() { if (!holding) return; clearTimeout(holding.timer); holding.btn.classList.remove('holding'); holding = null; }
  document.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-hold]'); if (b && e.button === 0) { e.preventDefault(); holdStart(b); } });
  ['pointerup', 'pointercancel', 'blur'].forEach((ev) => window.addEventListener(ev, holdEnd));
  document.addEventListener('pointerout', (e) => { if (holding && e.target === holding.btn && !holding.btn.contains(e.relatedTarget)) holdEnd(); });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && e.target.matches('[data-hold]')) { e.preventDefault(); holdStart(e.target); } });
  document.addEventListener('keyup', (e) => { if ((e.key === 'Enter' || e.key === ' ') && holding && e.target === holding.btn) holdEnd(); });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold]')) e.preventDefault(); });

  /* Velocity tilt: the price bubble hangs off the slider thumb and swings with how fast you drag, then settles on a spring. */
  const tilt = { el: null, x: 0, t: 0, vel: 0, ang: 0, spin: 0, raf: 0, down: false };
  function tiltLoop() {
    const s = tilt;
    s.vel *= 0.86; // drag speed fades once the hand slows down
    const target = Math.max(-26, Math.min(26, -s.vel * 22));
    s.spin = (s.spin + (target - s.ang) * 0.14) * 0.8;
    s.ang += s.spin;
    if (s.el) s.el.style.setProperty('--tilt', s.ang.toFixed(2) + 'deg');
    if (s.down || Math.abs(s.ang) > 0.05 || Math.abs(s.spin) > 0.05 || Math.abs(s.vel) > 0.01) s.raf = requestAnimationFrame(tiltLoop);
    else { s.raf = 0; if (s.el) s.el.style.setProperty('--tilt', '0deg'); }
  }
  function tiltKick() { if (!tilt.raf && !reduceMotion) tilt.raf = requestAnimationFrame(tiltLoop); }
  function rangeUpdate(input) {
    const wrap = input.closest('.vrange'); if (!wrap) return;
    const p = (input.value - input.min) / (input.max - input.min), lab = vrLabel(input.value);
    wrap.style.setProperty('--p', p);
    $('.vr-val', wrap).textContent = lab; $('.vr-bubble', wrap).textContent = lab.replace('/hr', '');
    input.setAttribute('aria-valuetext', lab);
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.matches('.vr-in')) return;
    const wrap = e.target.closest('.vrange'); wrap.classList.add('dragging');
    Object.assign(tilt, { el: wrap, x: e.clientX, t: performance.now(), vel: 0, down: true }); tiltKick();
  });
  document.addEventListener('pointermove', (e) => {
    if (!tilt.down) return;
    const now = performance.now(), dt = Math.max(8, now - tilt.t);
    tilt.vel = tilt.vel * 0.5 + ((e.clientX - tilt.x) / dt) * 0.5; // px per ms, lightly smoothed
    tilt.x = e.clientX; tilt.t = now; tiltKick();
  }, { passive: true });
  ['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, () => { if (!tilt.down) return; tilt.down = false; if (tilt.el) tilt.el.classList.remove('dragging'); }));
  document.addEventListener('input', (e) => {
    if (!e.target.matches('.vr-in')) return;
    rangeUpdate(e.target);
    if (!tilt.down) { tilt.el = e.target.closest('.vrange'); tilt.vel += (e.target.value > (tilt.lastV || 0) ? 0.6 : -0.6); tiltKick(); } // keyboard nudges swing it a little
    tilt.lastV = +e.target.value;
  });
  document.addEventListener('focusin', (e) => { if (e.target.matches('.vr-in')) tilt.lastV = +e.target.value; });

  /* Skeleton handoff: the veil laid over freshly loaded slots removes itself once its shimmer has wiped across. */
  document.addEventListener('animationend', (e) => { if (e.target.classList && e.target.classList.contains('skel-veil')) e.target.remove(); });

  /* ================= Views: home ================= */
  function viewHome() {
    const evs = S.boot.events;
    // Featured: the most booked plans, soonest first when tied, one per category.
    const tiles = evs.filter((e) => e.left > 0).sort((a, b) => b.taken - a.taken || a.ts - b.ts).filter((e, i, l) => l.findIndex((x) => x.cat === e.cat) === i).slice(0, 3);
    const week = evs.filter((e) => e.off <= 6);
    const weekCount = week.length;
    const todayN = week.filter((e) => e.off === 0).length, freeN = week.filter((e) => e.free).length;
    const nearN = S.loc ? week.filter((e) => distOf(e) <= 5).length : 0;
    const topCats = Object.entries(week.reduce((m, e) => { m[e.cat] = (m[e.cat] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const homeList = evs.filter((e) => S.homeCat === 'all' || e.cat === S.homeCat).slice(0, 8);
    const crewsShown = CREWS.filter((c) => c.status === 'published').sort((a, b) => b.members - a.members || b.featured - a.featured).slice(0, 4);
    const bwVenue = (S.bw.home && S.bw.home.venueId) || (S.boot.venues[0] || {}).id;
    const st = S.boot.stats;
    return `<div class="wrap">
      <section class="hero" aria-labelledby="heroTitle"><div>
        <a class="week-pill" href="/discover?when=week" aria-label="${weekCount} plans this week in ${esc(cityNames())}. See them all.">
          <span class="wp-live" aria-hidden="true"><span class="live"></span></span>
          <span class="wp-num num">${weekCount}</span>
          <span class="wp-text"><b>plans this week</b><small>in ${esc(cityNames())} · ${todayN} today · ${freeN} free${S.loc ? ` · ${nearN} within 5 km` : ''}</small></span>
          <span class="wp-go" aria-hidden="true">→</span></a>
        <div class="wp-cats" aria-label="This week by category">${topCats.map(([c, n]) => `<a class="chip" href="/discover?when=week&cat=${c}">${ic(c)}${n} ${esc(CAT[c].short)}</a>`).join('')}</div>
        <h1 class="display" id="heroTitle">Your city. Your people. Your next <em class="grad">story.</em></h1>
        <p class="lede">Padel at sunrise, a pottery class on Saturday, qawwali under the stars. Find what’s on, book your spot, and go with people who are into it too.</p>
        <div class="ctas"><a class="btn btn-primary magnet" href="/discover"><span class="mag">Explore what’s on <span class="arr">→</span></span></a><a class="btn btn-ghost magnet" href="/crews"><span class="mag">Find your crew</span></a></div>
        <div class="proof">${faces([...new Set(CREWS.flatMap((c) => c.faces))], 4)}${plural(st.members, 'member')} · ${plural(CREWS.length, 'crew')} · ${plural(evs.length, 'plan')} coming up</div></div>
        <div class="stack-tiles" aria-label="Featured plans">${tiles.map((e, i) => `<a class="tile t${i + 1}" href="/events/${e.id}">${aura(e.cat, e.id + 'tile', e.word)}<span class="tag tag-glass">${dayLabel(e.ts)} · ${fTime.format(e.ts)}${e.free ? ' · Free' : ''}</span><div class="tb"><span><b>${esc(e.title)}</b><small>${esc(e.area)} · ${e.left <= 10 && e.left > 0 ? `${e.left} spots left` : goingText(e)}</small></span><span class="go" aria-hidden="true">→</span></div></a>`).join('')}</div>
      </section>
      <form class="searchbar" data-form="hero-search" role="search" aria-label="Find something to do">
        <div class="sb-field q"><label for="hq">What</label><input id="hq" name="q" placeholder="Padel, qawwali, open mic" autocomplete="off"></div>
        <div class="sb-field"><label for="hcity">Where</label><select id="hcity" name="city">${cityOpts(S.city)}<option value="all"${S.city === 'all' ? ' selected' : ''}>${allCities()}</option></select></div>
        <div class="sb-field"><label for="hwhen">When</label><select id="hwhen" name="when"><option value="any">Any day</option><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="weekend">This weekend</option><option value="week">Next 7 days</option></select></div>
        <div class="sb-field"><label for="hprice">Budget</label><select id="hprice" name="price"><option value="any">Any price</option><option value="free">Free</option><option value="u2000">Under PKR 2,000</option></select></div>
        <button class="go-btn magnet" type="submit"><span class="mag">${ic('search')}Search</span></button></form>
      ${weekGlance(week)}
      ${nearSection()}

      <section class="section-tight" id="weekend" style="padding-bottom:0">
        <div class="cat-scroll" role="group" aria-label="Categories" style="margin-bottom:30px">${[['all', 'All']].concat(S.boot.categories.map((c) => [c.id, c.short])).map(([id, label]) => `<button class="chip" data-act="home-cat" data-cat="${id}" aria-pressed="${S.homeCat === id}">${ic(id)}${esc(label)}</button>`).join('')}</div>
        ${secHead('Coming up, <em>sorted.</em>', `Plans in ${esc(cityNames())}. Tap a category to narrow it down.`, '<a class="btn btn-ghost" href="/discover">See all <span class="arr">→</span></a>')}
        <div class="grid-cards" id="homeGrid">${homeGridHTML(homeList)}</div>
      </section>

      <section class="section" id="crews"><div class="crews-home"><div class="reveal">
        <h2 class="display h-lg">Your people are <em>out there.</em></h2>
        <p class="lede" style="margin:16px 0 24px">Crews are communities around one thing you love. Same faces every week, new friends every month.</p>
        <div class="row-wrap"><a class="btn btn-primary" href="/crews">Browse crews <span class="arr">→</span></a><a class="btn btn-ghost" href="/crews/new">Start a crew</a></div></div>
        <div class="crew-list">${crewsShown.map(crewRow).join('')}</div></div></section>

      ${S.boot.venues.length ? `<section class="section" style="padding-top:0">
        ${secHead('Less calling. <em>More playing.</em>', 'Live court availability from venues that run their calendar on fomo. Pick a slot, pay, play.', '<a class="btn btn-ghost" href="/venues">All venues <span class="arr">→</span></a>')}
        <div class="venue-wrap"><div class="vcards">${S.boot.venues.slice(0, 4).map(venueCard).join('')}</div>
        <div style="position:sticky;top:calc(var(--nav-h) + 20px)">${bwShell('home', bwVenue, true)}</div></div>
      </section>` : ''}

      <section class="section" style="padding-top:0"><div class="trust"><div class="reveal">
        <h2 class="display h-lg">Good plans. <em>Real people.</em></h2>
        <p class="lede" style="margin-top:14px">Going out with new people works when you know who they are, who you’re paying and what happens if plans change.</p>
        <div class="trust-list">${[
          ['shield', 'Verified hosts and venues', 'CNIC or business registration plus a selfie, reviewed by our team. No badge until it passes.'],
          ['money', 'No platform fees', 'The price on the listing is what you pay the host. fomo takes no cut from anyone.'],
          ['refund', 'Refund rules up front', 'Each listing shows the host’s cancellation rule before you reserve.'],
          ['chat', 'Chat without your number', 'Crew chat is for members only, and phone numbers are hidden automatically.'],
          ['star', 'Reviews from people who went', 'Only people with a completed booking can review.'],
          ['lock', 'Pay the host directly', 'Hosts add their JazzCash, Easypaisa, Raast or bank details. You pay them, they confirm, your spot is locked in. fomo never holds your money.']
        ].map(([i, t, d]) => `<div>${ic(i)}<span><b>${t}</b><span>${d}</span></span></div>`).join('')}</div>
        <a class="btn btn-ghost" style="margin-top:24px" href="/safety">How fomo keeps you safer <span class="arr">→</span></a></div>
        ${trustStage()}</div></section>

      <section class="section" style="padding-top:0">
        ${secHead('Your weekend, <em>sorted.</em>', 'Short lists our editors keep fresh, so you can decide in a minute.')}
        <div class="edit-grid">${S.boot.collections.map((c) => { const n = evs.filter((e) => colMatch(e, c)).length; return `<a class="edit" href="/collections/${c.id}">${aura(c.cat, c.id, '')}<span class="tag tag-glass count num">${n} plan${n === 1 ? '' : 's'}</span><div class="ecap"><h3>${esc(c.title)}</h3><p>${esc(c.caption)}</p></div></a>`; }).join('')}</div>
      </section>

      <section class="section" style="padding-top:0"><div class="biz"><div class="reveal">
        <p class="eyebrow">Anyone can host</p>
        <h2 class="display h-lg" style="margin-top:12px;font-size:clamp(32px,4vw,56px)">One account to join plans <em>and host them.</em></h2>
        <ul>${['List an event in a few minutes', 'Free RSVPs or paid spots', 'Guests pay you directly', 'Confirm payments in one tap', 'See who’s coming', 'No fees, ever'].map((t) => `<li>${ic('check')}${t}</li>`).join('')}</ul>
        <div class="row-wrap"><a class="btn btn-primary" href="/host/create">List your event <span class="arr">→</span></a><a class="btn btn-ghost" href="/host/venue">List your venue</a></div>
        <p class="fhint" style="margin-top:14px">Padel courts, studios, crews and first-timers all use the same account. Every new listing is checked once by the fomo admin before it goes public.</p></div>
        ${dashPreview()}</div></section>

      <section class="banner">${aura('music', 'banner', '')}<div class="bin"><h2 class="display">The best plans aren’t made in the <em>group chat.</em></h2><div class="row-wrap"><a class="btn btn-white magnet" href="/discover"><span class="mag">Explore fomo <span class="arr">→</span></span></a><a class="btn btn-ink magnet" href="/host/create"><span class="mag">Host your first event</span></a></div></div></section>
    </div>`;
  }
  /** Seven columns, today first: the whole week readable in a few seconds. */
  function weekGlance(week) {
    let cols = '';
    for (let o = 0; o < 7; o++) {
      const day = week.filter((e) => e.off === o).sort((a, b) => a.ts - b.ts);
      const ts = dayStart(o) + 12 * 3600e3;
      const label = o === 0 ? 'Today' : o === 1 ? 'Tomorrow' : fWd.format(ts);
      const more = day.length - 3;
      const href = o === 0 ? '/discover?when=today' : o === 1 ? '/discover?when=tomorrow' : '/discover?when=week';
      cols += `<div class="wg-day${o === 0 ? ' today' : ''}${day.length ? '' : ' empty'}"><div class="wg-head"><b>${label}</b><span class="muted num">${fDm.format(ts)}</span><span class="wg-n num" aria-label="${day.length} plans">${day.length}</span></div>
        ${day.length ? day.slice(0, 3).map((e) => `<a class="wg-item" href="/events/${e.id}"><span class="wg-dot c-${e.cat}" aria-hidden="true"></span><span><small class="num">${fTime.format(e.ts)}${S.loc ? ' · ' + fmtKm(distOf(e)).replace(' away', '') : ''}</small>${esc(e.title)}</span></a>`).join('') + (more > 0 ? `<a class="wg-more" href="${href}">+${more} more</a>` : '') : '<span class="muted wg-none">Nothing listed yet</span>'}</div>`;
    }
    return `<section class="week-glance" aria-labelledby="wgTitle"><div class="wg-top"><h2 class="display h-md" id="wgTitle">This week at a <em>glance.</em></h2><a class="btn btn-ghost btn-sm" href="/discover?when=week">See all ${week.length} <span class="arr">→</span></a></div><div class="wg-grid">${cols}</div></section>`;
  }
  /** "Near you": sorted by distance once the person shares a location, otherwise a prompt to do so. */
  function nearSection() {
    if (!S.loc) {
      return `<section class="near-cta" aria-label="Plans near you"><span class="nc-ic">${ic('pin')}</span><div><b class="h-sm">What’s happening near you?</b><p class="muted" style="margin:4px 0 0">Share your location and we’ll put the closest plans and courts first. It stays in your browser.</p></div><div class="row-wrap"><button class="btn btn-primary btn-sm" data-act="loc-ask">${ic('pin')}Use my location</button><button class="btn btn-ghost btn-sm" data-act="loc-pick">Pick my area</button></div></section>`;
    }
    const evs = S.boot.events.filter((e) => e.off <= 13).sort((a, b) => distOf(a) - distOf(b) || a.ts - b.ts).slice(0, 4);
    const vs = S.boot.venues.slice().sort((a, b) => distOf(a) - distOf(b)).slice(0, 3);
    return `<section class="section-tight" aria-labelledby="nearTitle" style="padding-bottom:0">
      <div class="sec-head"><div><p class="eyebrow" style="margin-bottom:10px">${ic('pin').replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px;margin-right:4px"')}Sorted by distance from <b>${esc(locLabel())}</b> · <button class="link" data-act="loc-menu-inline">change</button></p><h2 class="display h-lg" id="nearTitle">Happening <em>near you.</em></h2></div><a class="btn btn-ghost" href="/discover?sort=near">All plans by distance <span class="arr">→</span></a></div>
      <div class="grid-cards">${evs.map((e) => eventCard(e)).join('')}</div>
      <div class="near-venues">${vs.map((v) => `<a class="hostcard" href="/venues/${v.id}">${aura('sports', v.id, '', '', 'width:52px;height:52px;border-radius:14px;flex:none')}<span><span class="eyebrow">${esc(v.sport)} · ${fmtKm(distOf(v))}</span><br><b>${esc(v.name)}</b> <span class="muted">· ${esc(v.area)}</span></span></a>`).join('')}</div></section>`;
  }
  function homeGridHTML(list) {
    return list.length ? list.map((e) => eventCard(e)).join('') : `<div class="empty" style="grid-column:1/-1"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/host/create">Host the first one</a></div>`;
  }
  /** Three cards built from what is in the database right now: a host, the latest venue review and a real listing's price. */
  function trustStage() {
    const listed = S.boot.events.map((e) => e.host).filter((id, i, l) => l.indexOf(id) === i);
    const hid = listed.sort((a, b) => host(b).verified - host(a).verified || host(b).reviews - host(a).reviews || host(b).hosted - host(a).hosted)[0];
    const rv = S.boot.venues.flatMap((v) => v.reviews.map((x) => ({ ...x, venue: v.name }))).filter((x) => x.rating >= 4).sort((a, b) => a.sample - b.sample || b.createdAt - a.createdAt)[0];
    const paid = S.boot.events.find((e) => !e.free && e.left > 0);
    if (!hid && !rv && !paid) return '';
    const h = hid && host(hid);
    return `<div class="trust-stage" aria-label="A host profile, a review and a booking">
      ${h ? `<div class="tcard tc-host"><p class="eyebrow" style="margin-bottom:14px">Host profile</p><div class="hrow"><span class="big-av" style="background:${avatarBg(h.name)}">${esc(initials(h.name))}</span><div><b class="h-sm">${esc(h.name)}</b><div>${vbadge(h)}</div><span class="muted" style="font-size:12.5px">${esc(h.kind)} · since ${h.since}</span></div></div><div class="tc-stats"><div><b class="num">${h.hosted}</b><span>${h.hosted === 1 ? 'plan' : 'plans'} listed</span></div><div><b class="num">${h.rating ? h.rating.toFixed(1) : 'New'}</b><span>rating</span></div><div><b class="num">${h.reviews}</b><span>${h.reviews === 1 ? 'review' : 'reviews'}</span></div></div></div>` : ''}
      ${rv ? `<div class="tcard tc-review"><div class="row-wrap" style="justify-content:space-between">${starsOf(rv.rating)}<span class="tag${rv.sample ? '' : ' tag-green'}">${rv.sample ? 'Sample review' : 'Booked'}</span></div><p style="margin:12px 0 10px;font-size:14.5px">“${esc(rv.text)}”</p><span class="muted" style="font-size:12.5px">${esc(rv.name)}, after ${esc(rv.venue)}</span></div>` : ''}
      ${paid ? `<div class="tcard tc-receipt"><div class="row-wrap" style="justify-content:space-between"><p class="eyebrow">What you’d pay</p><span class="tag tag-green">No fees</span></div><div class="stack" style="gap:8px;margin-top:12px"><div class="sumrow"><span>${esc(paid.title)} × 1</span><span class="num">${pkr(paid.minPrice)}</span></div><div class="sumrow"><span class="muted">Paid to</span><span>${esc(host(paid.host).name)}${paid.payWith ? ` · ${esc(paid.payWith)}` : ''}</span></div><div class="sumrow" style="font-weight:600"><span>Total</span><span class="num">${pkr(paid.minPrice)}</span></div></div><div class="perf"></div><p class="note">${ic('check')}You send the transaction ID through fomo, and the host confirms the payment.</p></div>` : ''}
    </div>`;
  }
  const starsOf = (n) => `<span class="stars" aria-label="${n} out of 5">${'★★★★★'.slice(0, n)}<span style="color:var(--line-2)">${'★★★★★'.slice(n)}</span></span>`;
  const reviewBox = (x) => `<div class="box" style="padding:16px"><div class="row-wrap" style="justify-content:space-between"><b>${esc(x.name)}</b>${starsOf(x.rating)}</div><p style="margin:8px 0 4px">${esc(x.text)}</p><span class="muted" style="font-size:12.5px">${x.sample ? 'Sample review' : 'Booked'} · ${fDm.format(x.createdAt)}</span></div>`;
  function dashPreview() {
    const st = S.boot.stats, rows = S.boot.events.slice(0, 4);
    return `<div class="dash" aria-label="fomo right now"><div class="dash-bar"><i></i><i></i><i></i><span style="margin-left:8px">fomo right now</span></div><div class="dash-body">
      <div class="kpis"><div class="kpi"><span>Plans</span><b class="num">${S.boot.events.length}</b><em>coming up</em></div><div class="kpi"><span>Bookings</span><b class="num">${st.booked}</b><em>for upcoming plans</em></div><div class="kpi"><span>Members</span><b class="num">${st.members.toLocaleString('en-US')}</b><em>signed up</em></div><div class="kpi"><span>Fees</span><b class="num">PKR 0</b><em>fomo takes nothing</em></div></div>
      ${rows.length ? `<div class="tbl-wrap" style="margin-top:14px"><table class="tbl" style="min-width:0"><thead><tr><th>Next plans</th><th>When</th><th class="num">Spots</th></tr></thead><tbody>${rows.map((e) => `<tr><td><b><a href="/events/${e.id}" style="text-decoration:none">${esc(e.title)}</a></b></td><td>${whenLine(e)}</td><td class="num">${e.taken}/${e.cap}</td></tr>`).join('')}</tbody></table></div>` : ''}</div></div>`;
  }

  /* ================= Booking widget ================= */
  function bwShell(scope, venueId, withPicker) {
    if (!S.bw[scope]) S.bw[scope] = { venueId, off: 0, court: 0, hour: null, loading: false };
    S.bw[scope].venueId = venueId;
    return `<div class="bw" id="bw-${scope}" data-scope="${scope}" data-picker="${withPicker ? 1 : 0}">${bwInner(scope, withPicker)}</div>`;
  }
  function bwInner(scope, withPicker) {
    const st = S.bw[scope], v = VEN[st.venueId];
    const step = st.hour == null ? 2 : 3;
    const head = `<div class="row-wrap" style="justify-content:space-between;align-items:flex-start"><div><p class="eyebrow">Book a court</p><p class="h-sm" style="margin-top:4px">${withPicker ? 'Pick a slot, see the price' : 'Choose a time'}</p></div><div class="bw-steps" aria-hidden="true"><span class="on"><b>1</b>Date</span><span class="${step >= 2 ? 'on' : ''}"><b>2</b>Slot</span><span class="${step >= 3 ? 'on' : ''}"><b>3</b>Price</span></div></div>`;
    const picker = withPicker ? `<div><label class="flabel" for="bwv-${scope}">Venue</label><select class="field" id="bwv-${scope}" data-bw="venue">${S.boot.venues.map((x) => `<option value="${x.id}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)} · ${esc(x.sport)} · ${esc(x.area)}</option>`).join('')}</select></div>` : '';
    let dates = `<div><span class="flabel" id="bwd-${scope}">Date</span><div class="dates" role="group" aria-labelledby="bwd-${scope}">`;
    for (let o = 0; o < 7; o++) { const ts = dayStart(o) + 12 * 3600e3; dates += `<button class="date-btn" data-act="bw-date" data-off="${o}" aria-pressed="${st.off === o}" aria-label="${fLong.format(ts)}"><span class="dw">${o === 0 ? 'Today' : fWd.format(ts)}</span><span class="dd num">${fDm.format(ts).split(' ')[0]}</span></button>`; }
    dates += '</div></div>';
    const courts = v.courts.length > 1 ? `<div><span class="flabel">Court</span><div class="row-wrap">${v.courts.map((c, i) => `<button class="chip" data-act="bw-court" data-ci="${i}" aria-pressed="${st.court === i}">${esc(c)}</button>`).join('')}</div></div>` : '';
    let slots;
    const known = !!S.av[ymd(dayStart(st.off))];
    if (st.loading || !known) {
      st.skel = true;
      slots = '<div class="slots" aria-busy="true">' + skelTiles(v.close - v.open) + '</div><p class="sr" role="status">Loading availability</p>';
    } else {
      const list = []; let openN = 0;
      for (let h = v.open; h < v.close; h++) { const s = slotState(v, st.court, st.off, h); if (s === 'open' || s === 'yours') openN++; list.push([h, s]); }
      slots = openN === 0 ? alertBox('warn', 'alert', '<b>No open slots on this day.</b> Try another date or court.') : '';
      // Skeleton handoff: if a skeleton was on screen, lay an identical one over the real slots and let its shimmer wipe it away.
      const veil = st.skel && !reduceMotion ? `<div class="slots skel-veil" aria-hidden="true">${skelTiles(list.length)}</div>` : '';
      st.skel = false;
      slots += `<div class="slots-wrap"><div class="slots" role="group" aria-label="Time slots">${list.map(([h, s]) => {
        const na = !(s === 'open' || s === 'yours'); const sel = st.hour === h && !na;
        const lab = s === 'booked' ? 'Booked' : s === 'past' ? 'Past' : s === 'held' ? 'On hold' : s === 'yours' ? 'Your hold' : pkr(slotPrice(v, h)).replace('PKR ', '');
        return `<button class="slot" data-act="bw-slot" data-h="${h}" aria-pressed="${sel}"${na ? ' aria-disabled="true"' : ''} aria-label="${hourLabel(h)} to ${hourLabel(h + 1)}, ${na ? lab.toLowerCase() : 'available, ' + pkr(slotPrice(v, h))}"><span class="tm">${hourLabel(h)}</span><small>${lab}</small></button>`;
      }).join('')}</div>${veil}</div><div class="legend" aria-hidden="true"><span><i class="av"></i>Available</span><span><i class="sel"></i>Selected</span><span><i class="na"></i>Booked or past</span></div>`;
    }
    let sum = '';
    if (st.hour != null && !st.loading && known) {
      const price = slotPrice(v, st.hour);
      sum = `<div class="stack" style="gap:8px"><div class="sumrow"><span>${esc(v.courts[st.court])}, ${dayLabel(dayStart(st.off))}, ${hourLabel(st.hour)} to ${hourLabel(st.hour + 1)}</span><span class="num">${pkr(price)}</span></div><div class="sumrow total"><span>You pay the venue</span><span class="num">${pkr(price)}</span></div></div>
        <button class="btn btn-primary btn-block" data-act="bw-continue">Reserve this slot <span class="arr">→</span></button><p class="note">${ic('lock')}We hold it for 10 minutes while you add your details. Then you pay ${esc(v.name)} directly${v.payWith ? ` (${esc(v.payWith)})` : ''}. No fees.</p>`;
    } else if (!st.loading && known) sum = `<p class="note">${ic('info')}Pick an open slot to see the price. Evening rates apply from 5 PM.</p>`;
    return head + picker + dates + courts + slots + sum;
  }
  const skelTiles = (n) => Array.from({ length: n }, () => '<div class="skel" style="height:52px"></div>').join('');
  function renderBW(scope) { const el = $(`#bw-${scope}`); if (el) el.innerHTML = bwInner(scope, el.getAttribute('data-picker') === '1'); }
  async function ensureAv(off, force) {
    const d = ymd(dayStart(off));
    const cur = S.av[d];
    if (cur && !force && Date.now() - cur.at < 20000) return;
    const r = await API.get('/api/availability?date=' + d);
    S.av[d] = { at: Date.now(), venues: r.venues };
  }

  /* ================= Views: discover and events ================= */
  function viewDiscover(title) {
    const f = S.f, col = f.col ? colById(f.col) : null;
    let areas = [];
    S.boot.cities.forEach((c) => { if (c.live && (f.city === 'all' || f.city === c.id)) areas = areas.concat(S.boot.areas[c.id] || []); });
    const heading = title || (col ? col.title : 'What’s <em>on.</em>');
    return `<div class="wrap page-top"><p class="eyebrow" style="margin-bottom:10px">${col ? '<a class="link" href="/">The weekend edit</a> · collection' : `Explore · ${plural(S.boot.events.length, 'plan')} coming up`}</p><h1 class="display h-xl">${col ? esc(heading) : heading}</h1><p class="lede" style="margin-top:14px">${col ? esc(col.caption) : 'Search in English or Roman Urdu. Every filter updates the list straight away, and the link keeps your filters.'}</p></div>
      <div class="filterbar" style="margin-top:26px"><div class="wrap"><form class="fb-row fb-6" data-form="filters" role="search" aria-label="Filter events">
        <div class="q qwrap">${ic('search')}<label for="fq" class="sr">Search</label><input id="fq" class="field" data-filter="q" placeholder="Search: padel, qawwali, khel, workshop" value="${esc(f.q)}" autocomplete="off"></div>
        ${sel('fcity', 'city', 'City', cityPairs(), f.city)}
        ${sel('fwhen', 'when', 'When', [['any', 'Any date'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'This weekend'], ['week', 'Next 7 days']], f.when)}
        ${sel('fprice', 'price', 'Price', [['any', 'Any price'], ['free', 'Free'], ['paid', 'Paid'], ['u2000', 'Up to PKR 2,000']], f.price)}
        ${sel('farea', 'area', 'Area', [['all', 'All areas']].concat(areas.map((a) => [a, a])), f.area)}
        ${sel('fdist', 'dist', 'Distance', [['any', S.loc ? 'Any distance' : 'Near me…'], ['3', 'Within 3 km'], ['5', 'Within 5 km'], ['10', 'Within 10 km'], ['20', 'Within 20 km']], f.dist)}
      </form><div class="cat-scroll" style="margin-top:10px" role="group" aria-label="Category">${[['all', 'All']].concat(S.boot.categories.map((c) => [c.id, c.short])).map(([id, label]) => `<button class="chip" data-act="f-cat" data-cat="${id}" aria-pressed="${f.cat === id}">${ic(id)}${esc(label)}</button>`).join('')}</div></div></div>
      <div class="wrap" style="padding-bottom:90px"><div id="results">${resultsHTML()}</div></div>`;
  }
  const sel = (id, key, label, opts, val) => `<div><label for="${id}" class="sr">${label}</label><select id="${id}" class="field" data-filter="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  function resultsHTML() {
    const f = S.f, list = filterEvents(f), shown = list.slice(0, f.limit);
    const chips = [];
    if (f.q) chips.push(['q', `“${f.q}”`]);
    if (f.cat !== 'all') chips.push(['cat', CAT[f.cat].short]);
    if (f.city !== 'all') chips.push(['city', cityName(f.city)]);
    if (f.when !== 'any') chips.push(['when', { today: 'Today', tomorrow: 'Tomorrow', weekend: 'This weekend', week: 'Next 7 days' }[f.when]]);
    if (f.price !== 'any') chips.push(['price', { free: 'Free', paid: 'Paid', u2000: 'Up to PKR 2,000' }[f.price]]);
    if (f.area !== 'all') chips.push(['area', f.area]);
    if (f.dist !== 'any' && S.loc) chips.push(['dist', `Within ${f.dist} km`]);
    if (f.col && colById(f.col)) chips.push(['col', colById(f.col).title]);
    let extra = '';
    if (tokens(f.q).length) {
      const cr = CREWS.filter((c) => textMatch(f.q, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms])).slice(0, 2);
      const vs = S.boot.venues.filter((v) => textMatch(f.q, [v.name, v.sport, v.area, ...v.facilities])).slice(0, 2);
      if (cr.length || vs.length) extra = `<div class="split2" style="margin-bottom:26px">${cr.map((c) => `<a class="hostcard" href="/crews/${c.id}">${aura(c.cat, c.id, '', '', 'width:52px;height:52px;border-radius:14px;flex:none')}<span><span class="eyebrow">Crew</span><br><b>${esc(c.name)}</b> <span class="muted">· ${plural(c.members, 'member')}</span></span></a>`).join('')}${vs.map((v) => `<a class="hostcard" href="/venues/${v.id}">${aura('sports', v.id, '', '', 'width:52px;height:52px;border-radius:14px;flex:none')}<span><span class="eyebrow">Venue</span><br><b>${esc(v.name)}</b> <span class="muted">· ${esc(v.sport)}, ${pkr(v.price)}/hr</span></span></a>`).join('')}</div>`;
    }
    const head = `<div class="results-head"><div class="stack" style="gap:10px"><p class="h-sm num" aria-live="polite">${list.length} plan${list.length === 1 ? '' : 's'}</p>${chips.length ? `<div class="active-filters">${chips.map(([k, l]) => `<button data-act="f-clear" data-key="${k}" aria-label="Remove filter ${esc(l)}">${esc(l)}${ic('x')}</button>`).join('')}<button data-act="f-reset" style="border-style:dashed">Clear all</button></div>` : ''}</div>
      <div class="row-wrap"><label for="fsort" class="sr">Sort</label><select id="fsort" class="field" style="min-height:42px;width:auto" data-filter="sort"><option value="relevance"${f.sort === 'relevance' ? ' selected' : ''}>Best match</option><option value="near"${f.sort === 'near' ? ' selected' : ''}>Nearest to me</option><option value="date"${f.sort === 'date' ? ' selected' : ''}>Soonest</option><option value="price"${f.sort === 'price' ? ' selected' : ''}>Lowest price</option></select>
      <div class="seg" role="group" aria-label="Layout" data-glide="view"><button data-act="f-view" data-v="grid" aria-pressed="${f.view === 'grid'}" aria-label="Grid view">${ic('grid')}</button><button data-act="f-view" data-v="list" aria-pressed="${f.view === 'list'}" aria-label="List view">${ic('list')}</button></div></div></div>`;
    if (!list.length) return head + extra + '<div class="empty"><p class="display">Nothing here yet. <em>Start something.</em></p><p class="muted" style="margin:0;max-width:44ch">No plans match these filters. Widen the dates, clear a filter, or start a crew for it.</p><div class="row-wrap" style="justify-content:center"><button class="btn btn-primary btn-sm" data-act="f-reset">Clear filters</button><a class="btn btn-ghost btn-sm" href="/crews/new">Start a crew</a></div></div>';
    const body = f.view === 'list' ? `<div>${shown.map((e) => eventCard(e, 'list')).join('')}</div>` : `<div class="grid-cards">${shown.map((e) => eventCard(e)).join('')}</div>`;
    const more = list.length > shown.length ? `<div style="text-align:center;margin-top:40px"><button class="btn btn-ghost" data-act="f-more">Show more · ${list.length - shown.length} left</button></div>` : '';
    return head + extra + body + more;
  }
  function refreshResults() { const r = $('#results'); if (r) r.innerHTML = resultsHTML(); syncDiscoverUrl(); syncGlides(); }
  function syncDiscoverUrl() {
    if (!['discover', 'collection', 'category'].includes(S.route.name)) return;
    const p = new URLSearchParams();
    ['q', 'city', 'when', 'cat', 'price', 'area', 'dist', 'sort'].forEach((k) => { if (S.f[k] && S.f[k] !== FDEF[k]) p.set(k, S.f[k]); });
    if (S.f.col) p.set('col', S.f.col);
    const url = '/discover' + (p.toString() ? '?' + p : '');
    if (location.pathname + location.search !== url) { history.replaceState(null, '', url); lastPath = url; S.route = parse(); }
  }
  function viewEvents() {
    const c = S.evCat;
    const list = S.boot.events.filter((e) => c === 'all' || e.cat === c);
    const featured = S.boot.events.filter((e) => !e.free && e.left > 0).sort((a, b) => b.taken / b.cap - a.taken / a.cap)[0];
    const groups = {};
    list.forEach((e) => { const k = e.off <= 6 ? 'This week' : 'Next week and beyond'; (groups[k] = groups[k] || []).push(e); });
    return `<div class="wrap page-top"><div class="sec-head"><div><p class="eyebrow" style="margin-bottom:10px">Events · ${esc(cityNames())}</p><h1 class="display h-xl">Every plan, in <em>one place.</em></h1></div><a class="btn btn-ghost" href="/discover">Search and filter <span class="arr">→</span></a></div>
      ${featured ? `<p class="eyebrow" style="margin-bottom:12px"><b>Featured</b> · selling fastest</p>${eventCard(featured, 'wide')}` : ''}
      <div class="cat-scroll" style="margin-top:36px" role="group" aria-label="Category">${[['all', 'All']].concat(S.boot.categories.map((k) => [k.id, k.short])).map(([id, label]) => `<button class="chip" data-act="ev-cat" data-cat="${id}" aria-pressed="${c === id}">${ic(id)}${esc(label)}</button>`).join('')}</div>
      ${list.length ? Object.keys(groups).map((g) => `<h2 class="display h-md" style="margin:40px 0 20px">${g} <span class="muted num" style="font-size:18px;font-weight:500;letter-spacing:0">· ${groups[g].length}</span></h2><div class="grid-cards">${groups[g].map((e) => eventCard(e)).join('')}</div>`).join('') : '<div class="empty" style="margin-top:30px"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/host/create">Host the first one</a></div>'}
      <div style="height:90px"></div></div>`;
  }
  function viewEvent(id) {
    const e = EV[id]; if (!e) return view404();
    const h = host(e.host), c = CAT[e.cat], pct = Math.round(e.taken / e.cap * 100);
    const pickd = S.tierPick && S.tierPick.ev === id ? S.tierPick : { tier: e.tiers[0].id, qty: 1 };
    const t = e.tiers.find((x) => x.id === pickd.tier) || e.tiers[0];
    const qty = Math.min(pickd.qty, Math.max(1, e.left));
    const maxQ = Math.min(6, e.left);
    const related = S.boot.events.filter((x) => x.id !== e.id && (x.cat === e.cat || x.host === e.host)).slice(0, 4);
    const crew = CREWS.find((k) => k.events.includes(e.id));
    const mine = !!(S.me && e.ownerId === S.me.id);
    const ld = { '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: new Date(e.ts).toISOString(), endDate: new Date(e.endTs).toISOString(), eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: { '@type': 'Place', name: e.place, address: `${e.area}, ${cityName(e.city)}, Pakistan` }, organizer: { '@type': 'Organization', name: h.name }, offers: e.tiers.map((x) => ({ '@type': 'Offer', name: x.name, price: x.price, priceCurrency: 'PKR', availability: e.left ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut' })) };
    setJsonLd(ld);
    const panel = `<aside class="panel" aria-label="Tickets"><div class="row-wrap" style="justify-content:space-between"><p class="h-sm">${e.free ? 'RSVP' : 'Tickets'}</p>${spotsLabel(e)}</div>
      <fieldset style="border:0;padding:0;margin:0;display:grid;gap:10px"><legend class="sr">Choose a ticket type</legend>${e.tiers.map((x) => `<label class="tier${e.left === 0 ? ' sold' : ''}"><input type="radio" name="tier" value="${x.id}" data-act="tier" data-ev="${e.id}"${x.id === t.id ? ' checked' : ''}${e.left === 0 ? ' disabled' : ''}><span style="flex:1"><span class="row-wrap" style="justify-content:space-between"><b>${esc(x.name)}</b><span class="price ${x.price ? 'num' : 'free'}">${x.price ? pkr(x.price) : 'Free'}</span></span>${x.note ? `<span class="muted" style="font-size:13px">${esc(x.note)}</span>` : ''}</span></label>`).join('')}</fieldset>
      ${e.left > 0 ? `<div class="row-wrap" style="justify-content:space-between"><span id="qtyl" style="font-weight:600;font-size:14px">${e.free ? 'Spots' : 'Quantity'}</span><div class="qty" role="group" aria-labelledby="qtyl"><button data-act="qty" data-d="-1" data-ev="${e.id}" aria-label="Fewer"${qty <= 1 ? ' disabled' : ''}>−</button><output class="num" aria-live="polite">${qty}</output><button data-act="qty" data-d="1" data-ev="${e.id}" aria-label="More"${qty >= maxQ ? ' disabled' : ''}>+</button></div></div>
        <div class="stack" style="gap:8px"><div class="sumrow"><span class="muted">${esc(t.name)} × ${qty}</span><span class="num">${t.price ? pkr(t.price * qty) : 'Free'}</span></div>${t.price ? `<div class="sumrow total"><span>You pay the host</span><span class="num">${pkr(t.price * qty)}</span></div>` : ''}</div>
        ${mine ? alertBox('info', 'info', '<b>This is your event.</b> Share it so people can join. Manage guests and payments in <a class="link" href="/host/guests">Your hosting</a>.') : `<button class="btn btn-primary btn-block magnet" data-act="get-tickets" data-ev="${e.id}"><span class="mag">${e.free ? 'RSVP' : 'Reserve a spot'} <span class="arr">→</span></span></button>`}` : alertBox('warn', 'alert', '<b>Sold out.</b> Save it and check back, spots open up when people cancel.')}
      <div class="stack" style="gap:6px"><div class="row-wrap" style="justify-content:space-between;font-size:12.5px"><span class="muted num">${e.taken} of ${e.cap} spots taken</span><span class="muted num">${pct}%</span></div><div class="capbar" role="img" aria-label="${pct}% of capacity taken"><i style="width:${pct}%"></i></div></div>
      <div class="row-wrap">${saveBtn(e.id).replace('class="save"', 'class="save" style="border:1px solid var(--line)"')}<button class="btn btn-ghost btn-sm" data-act="share" data-ev="${e.id}">${ic('share')}Share</button></div>
      <p class="note">${ic('lock')}${e.free ? 'Free to join. Your spot is confirmed straight away.' : `Reserve now, then pay ${esc(h.name)} directly${e.payWith ? ` by ${esc(e.payWith)}` : ''}. The host confirms your payment. fomo never handles money and charges no fees.`}</p></aside>`;
    return `<div class="wrap"><section class="dhero"><div class="art">${aura(e.cat, e.id + 'hero', e.word)}</div>
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/events">Events</a><span aria-hidden="true">/</span><a href="/categories/${e.cat}">${esc(c.name)}</a></nav>
      <h1 class="display">${esc(e.title)}</h1>
      <div class="row-wrap" style="margin-top:16px;gap:8px"><span class="tag tag-ink">${esc(c.short)}</span>${e.age ? `<span class="tag tag-warn">${e.age}+ only</span>` : '<span class="tag">All ages</span>'}${e.licensed ? '<span class="tag tag-violet">Licensed venue</span>' : ''}${e.sample ? '<span class="tag">Sample listing</span>' : ''}</div></section>
      <div class="detail"><div style="min-width:0">
        <div class="facts"><div><span>Date</span><b>${fLong.format(e.ts)}</b></div><div><span>Time, PKT</span><b class="num">${fTime.format(e.ts)} to ${fTime.format(e.endTs)}</b></div><div><span>Where</span><b>${esc(e.area)}, ${esc(cityName(e.city))}</b>${S.loc ? `<small class="muted" style="display:block;margin-top:2px">${fmtKm(distOf(e)).replace(' away', '')} from ${esc(locLabel())}</small>` : ''}</div></div>
        <div class="dsec"><h2>About</h2><p>${esc(e.desc)}</p></div>
        ${e.expect.length ? `<div class="dsec"><h2>What to expect</h2><ul class="ticks">${e.expect.map((x) => `<li>${ic('check')}${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="dsec"><h2>Where</h2><p>${esc(e.place)}, ${esc(e.area)}, ${esc(cityName(e.city))}</p>${mapPlate(e.area)}<p style="margin-top:12px"><a class="link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place + ', ' + e.area + ', ' + cityName(e.city) + ', Pakistan')}" target="_blank" rel="noopener">Open in Google Maps ↗</a></p></div>
        <div class="dsec"><h2>Your host</h2><div class="hostcard"><span class="big-av" style="background:${avatarBg(h.name)}">${esc(initials(h.name))}</span><div style="flex:1;min-width:0"><b class="h-sm">${esc(h.name)}</b><div class="row-wrap" style="gap:12px">${vbadge(e.host)}<span class="muted" style="font-size:13px">${esc(h.kind)} · since ${h.since}</span></div>${h.bio ? `<p class="muted" style="margin:8px 0 0;font-size:14px">${esc(h.bio)}</p>` : ''}</div><div style="text-align:right"><b class="num" style="font-size:22px;letter-spacing:-.03em">${h.rating ? h.rating.toFixed(1) : 'New'}</b><br><span class="muted" style="font-size:12px">${h.rating ? plural(h.reviews, 'review') : 'no reviews yet'}</span></div></div>
          ${h.verified ? '' : `<p class="note" style="margin-top:12px">${ic('info')}This host hasn’t finished identity verification. The listing was reviewed, but the verified badge only appears after the check passes.</p>`}${(h.latest || []).length ? `<div class="stack" style="margin-top:14px">${h.latest.map(reviewBox).join('')}</div>` : ''}${crew ? `<p style="margin-top:14px">Part of <a class="link" href="/crews/${crew.id}">${esc(crew.name)}</a>.</p>` : ''}</div>
        <div class="dsec"><h2>Refunds and cancellations</h2><p>${esc(S.boot.refundPolicies[e.refund])}</p></div>
        <div class="dsec"><h2>Age and safety</h2><ul class="ticks">${e.age ? `<li>${ic('shield')}Ages ${e.age} and up. Bring your CNIC or B-form; it’s checked at the door.</li>` : `<li>${ic('shield')}All ages welcome. Under-16s come with an adult.</li>`}${e.licensed ? `<li>${ic('shield')}${esc(e.permit || 'Venue licence on file')}. No alcohol is served or allowed.</li>` : ''}<li>${ic('chat')}Questions? Ask in the crew chat after you RSVP. Your number stays hidden.</li><li>${ic('flag')}Something wrong with this listing? <button class="link" data-act="report-open" data-type="event" data-id="${e.id}">Report it</button>.</li></ul><div id="reportBox"></div></div>
        <div class="dsec" style="border-bottom:0"><h2>Who’s going</h2><div class="row-wrap">${faces(e.going, 5)}<span class="muted" style="font-size:14px">${e.taken ? `${e.taken} going. Only people who chose to show their attendance appear here.` : 'Nobody yet. Be the first.'}</span></div></div>
      </div>${panel}</div>
      ${related.length ? `<section class="section-tight" style="border-top:1px solid var(--line)"><h2 class="display h-md" style="margin-bottom:24px">More like <em>this.</em></h2><div class="grid-cards">${related.map((x) => eventCard(x)).join('')}</div></section>` : ''}
      ${e.left > 0 && !mine ? `<div class="mobile-cta"><span><span class="eyebrow" style="display:block;margin-bottom:4px">${whenLine(e)}</span>${priceLabel(e)}</span><button class="btn btn-primary" data-act="get-tickets" data-ev="${e.id}">${e.free ? 'RSVP' : 'Reserve'}</button></div>` : ''}</div>`;
  }
  function setJsonLd(obj) {
    let s = document.getElementById('ld-json');
    if (!obj) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('script'); s.type = 'application/ld+json'; s.id = 'ld-json'; document.head.appendChild(s); }
    s.textContent = JSON.stringify(obj);
  }

  /* ================= Views: venues ================= */
  function venueMatches(v) {
    const f = S.vf;
    if (f.city !== 'all' && v.city !== f.city) return false;
    if (f.sport !== 'all' && !(v.sports || []).includes(f.sport)) return false;
    if (f.inout === 'indoor' && !v.indoor) return false;
    if (f.inout === 'outdoor' && v.indoor) return false;
    if (f.max !== 'any' && v.price > +f.max) return false;
    if (f.time !== 'any') {
      const [a, b] = { morning: [6, 12], afternoon: [12, 17], evening: [17, 24] }[f.time];
      let ok = false;
      v.courts.forEach((_, ci) => { for (let h = Math.max(a, v.open); h < Math.min(b, v.close); h++) if (slotState(v, ci, f.off, h) === 'open') ok = true; });
      if (!ok) return false;
    }
    return true;
  }
  const vsel = (id, key, label, opts, val) => `<div><label for="${id}" class="sr">${label}</label><select id="${id}" class="field" data-vfilter="${key}">${opts.map(([v, l]) => `<option value="${v}"${v === val ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
  /** Max price per hour as a slider. The far right end means any price. Its bubble swings with drag speed (see tiltRange). */
  const vrLabel = (v) => (+v >= VR.max ? 'Any price' : `Up to ${pkr(+v)}/hr`);
  function priceRange(cur) {
    const v = cur === 'any' ? VR.max : Math.min(VR.max, Math.max(VR.min, +cur || VR.max));
    return `<div class="vrange" style="--p:${(v - VR.min) / (VR.max - VR.min)}"><div class="vr-top"><label for="vmax">Price</label><b class="vr-val">${vrLabel(v)}</b></div>
      <input type="range" id="vmax" class="vr-in" min="${VR.min}" max="${VR.max}" step="${VR.step}" value="${v}" data-vfilter="max" aria-valuetext="${vrLabel(v)}">
      <output class="vr-bubble" for="vmax" aria-hidden="true">${vrLabel(v).replace('/hr', '')}</output></div>`;
  }
  function viewVenues() {
    const f = S.vf, vs = S.boot.venues.filter(venueMatches);
    if (S.loc) vs.sort((a, b) => distOf(a) - distOf(b));
    let dates = '';
    for (let o = 0; o < 7; o++) { const ts = dayStart(o) + 12 * 3600e3; dates += `<button class="date-btn" data-act="vf-date" data-off="${o}" aria-pressed="${f.off === o}" aria-label="${fLong.format(ts)}"><span class="dw">${o === 0 ? 'Today' : fWd.format(ts)}</span><span class="dd num">${fDm.format(ts).split(' ')[0]}</span></button>`; }
    return `<div class="wrap page-top"><p class="eyebrow" style="margin-bottom:10px">Venues · ${plural(S.boot.venues.length, 'venue')}</p><h1 class="display h-xl">Less calling.<br><em>More playing.</em></h1><p class="lede" style="margin-top:14px">Courts and grounds that run their own calendars on fomo. If it shows open, it’s open.</p></div>
      <div class="filterbar" style="margin-top:26px"><div class="wrap"><form class="fb-row" data-form="vfilters" aria-label="Filter venues">
        ${vsel('vcity', 'city', 'City', cityPairs(), f.city)}
        ${vsel('vsport', 'sport', 'Sport', [['all', 'All sports']].concat(sportList().map((x) => [x, x])), f.sport)}
        ${vsel('vtime', 'time', 'Time', [['any', 'Any time'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening, 5 PM on']], f.time)}
        ${priceRange(f.max)}
        ${vsel('vio', 'inout', 'Setting', [['any', 'Indoor or outdoor'], ['indoor', 'Indoor'], ['outdoor', 'Outdoor']], f.inout)}
      </form><div class="dates" style="margin-top:10px" role="group" aria-label="Date">${dates}</div></div></div>
      <div class="wrap" style="padding-block:30px 90px"><p class="h-sm num" style="margin-bottom:22px" aria-live="polite">${vs.length} venue${vs.length === 1 ? '' : 's'} · ${dayLabel(dayStart(f.off))}${S.loc ? ` · <span class="muted" style="font-weight:500">nearest to ${esc(locLabel())} first</span>` : ` · <button class="link" style="font-weight:500" data-act="loc-ask">sort by distance</button>`}</p>
      ${vs.length ? `<div class="vcards" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr))">${vs.map(venueCard).join('')}</div>` : '<div class="empty"><p class="display">No courts <em>match.</em></p><p class="muted" style="margin:0">Try another time of day or a higher price limit.</p><button class="btn btn-primary btn-sm" data-act="vf-reset">Reset filters</button></div>'}</div>`;
  }
  function viewVenue(id) {
    const v = VEN[id]; if (!v) return view404();
    return `<div class="wrap"><section class="dhero"><div class="art">${aura('sports', v.id + 'hero', v.sport.toLowerCase())}</div>
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/venues">Venues</a><span aria-hidden="true">/</span><span>${esc(v.sport)}</span></nav>
      <h1 class="display">${esc(v.name)}</h1><div class="row-wrap" style="margin-top:16px;gap:8px">${v.verified ? `<span class="tag tag-violet">${ic('shield')}Verified venue</span>` : ''}<span class="tag">${v.indoor ? 'Indoor' : 'Outdoor'}</span>${v.source === 'seed' ? '<span class="tag">Sample venue</span>' : ''}</div></section>
      <div class="detail"><div style="min-width:0">
        <div class="facts"><div><span>Price</span><b class="num">${pkr(v.price)}/hr</b>${S.loc ? `<small class="muted" style="display:block;margin-top:2px">${fmtKm(distOf(v))}</small>` : ''}</div><div><span>Evenings, 5 PM on</span><b class="num">${pkr(v.peak)}/hr</b></div><div><span>Open, PKT</span><b class="num">${hourLabel(v.open)} to ${hourLabel(v.close)}</b></div></div>
        <div class="dsec"><h2>Location</h2><p>${esc(v.address)}</p>${mapPlate(v.area)}<p style="margin-top:12px"><a class="link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address + ', Pakistan')}" target="_blank" rel="noopener">Open in Google Maps ↗</a></p></div>
        <div class="dsec"><h2>Facilities</h2><div class="fac">${v.facilities.map((x) => `<span style="font-size:13.5px;padding:7px 12px">${esc(x)}</span>`).join('')}</div></div>
        <div class="dsec"><h2>House rules</h2><ul class="ticks">${v.rules.map((x) => `<li>${ic('check')}${esc(x)}</li>`).join('')}</ul></div>
        <div class="dsec"><h2>Paying</h2><p>Reserve a slot here, then pay ${esc(v.name)} directly${v.payWith ? ` by <b>${esc(v.payWith)}</b>` : ''}. You’ll see their details after you reserve. The venue confirms your payment; fomo never handles the money.</p></div>
        <div class="dsec"><h2>Cancellation</h2><p>${esc(S.boot.refundPolicies.venue)}</p></div>
        <div class="dsec"><h2>Reviews <span class="muted num" style="font-size:16px;font-weight:500;letter-spacing:0">· ${v.rating ? `★ ${v.rating.toFixed(1)} from ${v.reviewCount}` : 'none yet'}</span></h2><p class="muted" style="font-size:13.5px">Only people with a completed booking can review.</p><div class="stack" style="margin-top:14px">${v.reviews.map(reviewBox).join('')}</div></div>
        <div class="dsec" style="border-bottom:0"><h2>Questions?</h2><p>Message the venue inside fomo. Your number stays private.</p><button class="btn btn-ghost btn-sm" data-act="msg-venue" data-v="${v.id}">${ic('chat')}Message ${esc(v.name)}</button><div id="msgBox"></div></div>
      </div><div class="panel bare">${bwShell('venue', v.id, false)}</div></div></div>`;
  }

  /* ================= Views: crews ================= */
  function crewList() {
    const list = CREWS.filter((c) => (S.ccat === 'all' || c.cat === S.ccat) && (S.ccity === 'all' || c.city === S.ccity) && textMatch(S.cq, [c.name, c.desc, CAT[c.cat].name, ...CAT[c.cat].terms]));
    return list.sort(S.csort === 'new' ? (a, b) => b.createdAt - a.createdAt : (a, b) => b.members - a.members);
  }
  function crewResults(list) { return `<p class="h-sm num" style="margin-bottom:20px" aria-live="polite">${list.length} crew${list.length === 1 ? '' : 's'}</p>${list.length ? `<div class="grid-cards">${list.map(crewCard).join('')}</div>` : '<div class="empty"><p class="display">Nothing here yet. <em>Start something.</em></p><a class="btn btn-primary btn-sm" href="/crews/new">Start this crew</a></div>'}`; }
  function viewCrews() {
    const feat = CREWS.filter((c) => c.featured);
    return `<div class="wrap page-top"><div class="sec-head"><div><p class="eyebrow" style="margin-bottom:10px">Crews · ${plural(CREWS.length, 'community', 'communities')}</p><h1 class="display h-xl">Your people are<br><em>out there.</em></h1></div><a class="btn btn-primary" href="/crews/new">${ic('plus')}Start a crew</a></div>
      <p class="eyebrow" style="margin-bottom:14px"><b>Featured</b></p><div class="grid-cards" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))">${feat.map(crewCard).join('')}</div>
      <div style="margin-top:48px" class="box"><form class="fb-row" style="grid-template-columns:minmax(0,1.6fr) repeat(3,minmax(0,1fr))" data-form="cfilters" aria-label="Filter crews"><div class="q qwrap">${ic('search')}<label for="cq" class="sr">Search crews</label><input id="cq" class="field" data-cf="cq" placeholder="Search by interest: hiking, film, kitab" value="${esc(S.cq)}"></div>
        <div><label for="ccat" class="sr">Category</label><select id="ccat" class="field" data-cf="ccat"><option value="all">All interests</option>${S.boot.categories.map((c) => `<option value="${c.id}"${S.ccat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div><label for="ccity" class="sr">City</label><select id="ccity" class="field" data-cf="ccity"><option value="all">${allCities()}</option>${cityOpts(S.ccity)}</select></div>
        <div><label for="csort" class="sr">Sort</label><select id="csort" class="field" data-cf="csort"><option value="popular"${S.csort === 'popular' ? ' selected' : ''}>Most members</option><option value="new"${S.csort === 'new' ? ' selected' : ''}>Newest</option></select></div></form></div>
      <div id="crewResults" style="padding-block:28px 90px">${crewResults(crewList())}</div></div>`;
  }
  function viewCrew(id) {
    const c = crewById(id); if (!c) return view404();
    const joined = isJoined(c.id), requested = isRequested(c.id), approve = c.visibility === 'Members approve', isOwner = S.me && c.ownerId === S.me.id;
    const evs = c.events.map((x) => EV[x]).filter(Boolean);
    const related = CREWS.filter((x) => x.id !== c.id && x.status === 'published').sort((a, b) => (b.cat === c.cat) - (a.cat === c.cat)).slice(0, 3);
    const msgs = S.chat[c.id];
    let chat;
    if (joined && msgs) {
      chat = `<div class="box"><div class="row-wrap" style="justify-content:space-between;margin-bottom:12px"><b>Crew chat</b><span class="tag">Members only · numbers hidden</span></div><div class="chat" id="chatList">${msgs.map((m) => `<div class="msg${m.me ? ' me' : ''}"><small>${esc(m.name)}</small>${esc(m.text)}</div>`).join('') || '<p class="muted">No messages yet. Say hi.</p>'}</div>
        <form data-form="chat" data-crew="${c.id}" class="row-wrap" style="margin-top:12px;flex-wrap:nowrap" novalidate><label for="chatIn" class="sr">Message</label><input id="chatIn" name="text" class="field" placeholder="Write to the crew" maxlength="500" autocomplete="off"><button class="btn btn-primary btn-sm" type="submit">Send</button></form></div>`;
    } else {
      chat = `<div class="box" style="text-align:center"><span style="display:inline-grid;place-items:center;width:46px;height:46px;border-radius:50%;border:1px solid var(--line-2);margin-bottom:10px">${ic('lock')}</span><p class="h-sm">Members-only chat</p><p class="muted empty-note">${requested ? 'Your request is with the crew’s founder. The chat opens here as soon as they let you in.' : `${approve ? 'Ask to join, and once the founder approves you can read and post.' : 'Join the crew to read and post.'} The server checks membership on every message, not just this screen.`}</p><button class="btn ${requested ? 'btn-ghost' : 'btn-primary'} btn-sm" data-act="${requested ? 'leave' : 'join'}" data-crew="${c.id}">${requested ? 'Withdraw request' : approve ? 'Ask to join' : 'Join to chat'}</button></div>`;
    }
    const hostsHtml = c.hosts.map((hid) => { const h = host(hid); return `<div class="row-wrap" style="flex-wrap:nowrap"><span class="avatar" style="background:${avatarBg(h.name)};cursor:default">${esc(initials(h.name))}</span><span><b style="font-size:14px">${esc(h.name)}</b><br>${vbadge(hid, true)}</span></div>`; }).join('') + (c.ownerName ? `<div class="row-wrap" style="flex-wrap:nowrap"><span class="avatar" style="background:${avatarBg(c.ownerName)};cursor:default">${esc(initials(c.ownerName))}</span><span><b style="font-size:14px">${esc(c.ownerName)}${isOwner ? ' (you)' : ''}</b><br><span class="muted" style="font-size:12.5px">Founder</span></span></div>` : '');
    return `<div class="wrap"><section class="dhero"><div class="art">${aura(c.cat, c.id + 'hero', c.word)}</div>
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/crews">Crews</a><span aria-hidden="true">/</span><span>${esc(CAT[c.cat].name)}</span></nav>
      <h1 class="display">${esc(c.name)}</h1><div class="row-wrap" style="margin-top:16px;gap:8px"><span class="tag tag-ink">${esc(CAT[c.cat].short)}</span><span class="tag">${esc(cityName(c.city))}</span><span class="tag">${esc(c.visibility || 'Public')}</span>${c.status === 'pending' ? '<span class="tag tag-warn">In review · only you can see this</span>' : ''}</div></section>
      <div class="detail"><div style="min-width:0">
        ${c.status === 'pending' ? alertBox('warn', 'info', '<b>Submitted for review.</b> The trust team approves new crews before they appear in search. Until then only you can see this page.') : ''}
        <div class="dsec"><h2>About</h2><p>${esc(c.desc)}</p></div>
        <div class="dsec"><h2>Upcoming</h2>${evs.length ? `<div>${evs.map((e) => eventCard(e, 'list')).join('')}</div>` : `<p class="muted">No plans yet. ${isOwner ? (c.status === 'published' ? `<a class="link" href="/host/create?crew=${encodeURIComponent(c.id)}">Create the first one</a>.` : 'You can add one once the crew is approved.') : 'Join to hear when the first one is posted.'}</p>`}</div>
        ${canManageCrew(c) ? `<div class="dsec"><h2>Join requests</h2>${joinRequests(c)}</div>` : ''}<div class="dsec"><h2>Chat</h2>${chat}</div>
        <div class="dsec" style="border-bottom:0"><h2>Crew rules</h2><ul class="ticks">${(c.rules || []).map((r) => `<li>${ic('check')}${esc(r)}</li>`).join('')}</ul></div></div>
      <aside class="panel" aria-label="Membership"><div class="row-wrap" style="justify-content:space-between"><span class="num" style="font:700 34px/1 var(--f-sans);letter-spacing:-.04em">${c.members.toLocaleString('en-US')}</span>${faces(c.faces, 4)}</div><span class="muted" style="margin-top:-10px;font-size:13.5px">${c.members === 1 ? 'member' : 'members'}</span>
        ${joined ? `${alertBox('ok', 'check', '<b>You’re in.</b> Meet your new weekend crew.')}<button class="btn btn-ghost btn-block" data-act="leave" data-crew="${c.id}">Leave crew</button>` : requested ? `${alertBox('info', 'info', '<b>Request sent.</b> The founder decides who joins this crew.')}<button class="btn btn-ghost btn-block" data-act="leave" data-crew="${c.id}">Withdraw request</button>` : `<button class="btn btn-primary btn-block" data-act="join" data-crew="${c.id}">${approve ? 'Ask to join' : 'Join crew'}</button>`}
        <div><p class="eyebrow" style="margin-bottom:12px">Hosts</p><div class="stack" style="gap:12px">${hostsHtml}</div></div>
        <button class="link" style="align-self:flex-start;font-size:13px" data-act="report-open" data-type="crew" data-id="${c.id}">Report this crew</button><div id="reportBox"></div></aside></div>
      <section class="section-tight" style="border-top:1px solid var(--line)"><h2 class="display h-md" style="margin-bottom:24px">Related <em>crews.</em></h2><div class="grid-cards">${related.map(crewCard).join('')}</div></section></div>`;
  }
  function joinRequests(c) {
    const open = S.requests[c.id] || [];
    if (!open.length) return '<p class="muted">Nobody is waiting. New requests show up here for you to approve or decline.</p>';
    return `<ul class="req-list">${open.map((q) => `<li class="box"><span><b>${esc(q.name)}</b><br><span class="muted">Asked ${esc(dayLabel(q.createdAt))}, ${fTime.format(q.createdAt)}</span></span><span class="row-wrap"><button class="btn btn-primary btn-sm" data-act="req-decide" data-crew="${c.id}" data-id="${esc(q.id)}" data-d="approve" aria-label="Approve ${esc(q.name)}">Approve</button><button class="btn btn-ghost btn-sm" data-act="req-decide" data-crew="${c.id}" data-id="${esc(q.id)}" data-d="decline" aria-label="Decline ${esc(q.name)}">Decline</button></span></li>`).join('')}</ul>`;
  }
  function viewCrewNew() {
    if (!S.me) return gate('Sign in to start a crew', 'Crews are run by verified members, so people know who they’re meeting.', '/crews/new');
    return `<div class="wrap page-top" style="max-width:880px"><p class="eyebrow" style="margin-bottom:10px">New crew</p><h1 class="display h-xl">Start <em>something.</em></h1><p class="lede" style="margin-top:14px">Tell people what your crew is about. New crews are reviewed before they show up in search.</p>
      <form class="box form-grid" style="margin:32px 0 90px" data-form="crew-new" novalidate>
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

  /* ================= Views: auth ================= */
  const withNext = (path, next) => next ? `${path}?next=${encodeURIComponent(next)}` : path;
  /** Where to go after signing in: only same-site paths, never another origin. */
  function nextPath() { const n = new URLSearchParams(location.search).get('next'); return n && n.startsWith('/') && !n.startsWith('//') ? n : null; }
  function gate(title, body, after) {
    return `<div class="wrap page-top"><div class="auth" style="text-align:center;padding-top:30px"><span style="display:inline-grid;place-items:center;width:58px;height:58px;border-radius:50%;background:var(--card);border:1px solid var(--line);margin-bottom:18px">${ic('lock')}</span><h1 class="display h-md">${title}</h1><p class="lede" style="margin:14px auto 26px">${body}</p><div class="row-wrap" style="justify-content:center"><a class="btn btn-primary" href="${esc(withNext('/signup', after))}">Create an account</a><a class="btn btn-ghost" href="${esc(withNext('/login', after))}">Log in</a></div></div></div>`;
  }
  function viewSignup() {
    if (S.me) return `<div class="wrap page-top auth"><h1 class="display h-md">You’re <em>signed in.</em></h1><p class="lede" style="margin-top:12px">Signed in as ${esc(S.me.name)}.</p><a class="btn btn-primary" style="margin-top:20px" href="/account">Go to your profile</a></div>`;
    if (S.otp) {
      return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · verify your number</p><h1 class="display h-md" style="margin-top:10px">Check your <em>phone.</em></h1><p class="lede" style="margin-top:12px">We sent a 6-digit code to ${esc(S.otp.phoneMasked)}. In this local build there is no SMS service: the code is printed in the terminal running the server.</p>
        ${S.otp.devCode ? alertBox('info', 'info', `Development mode: your code is <b class="mono">${esc(S.otp.devCode)}</b>`) : ''}
        <form class="box stack" style="margin-top:24px" data-form="otp" novalidate>${field('otp', 'Verification code', '<input id="otp" class="field mono" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits" style="font-size:22px;letter-spacing:.3em">')}<button class="btn btn-primary btn-block" type="submit">Verify and finish</button><button class="btn btn-ghost btn-block" type="button" data-act="otp-back">Change details</button></form></div>`;
    }
    const d = S.signDraft || {};
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · create your account</p><h1 class="display h-md" style="margin-top:10px">Show up for <em>something.</em></h1><p class="lede" style="margin-top:12px">${nextPath() ? 'Create an account to continue. ' : ''}You’ll verify your mobile number next.</p>
      <form class="box form-grid" style="margin-top:24px" data-form="signup" novalidate>
        ${field('su-name', 'Full name', `<input id="su-name" class="field" name="name" autocomplete="name" value="${esc(d.name || '')}">`, 'full')}
        ${field('su-email', 'Email', `<input id="su-email" class="field" type="email" name="email" autocomplete="email" value="${esc(d.email || '')}">`, 'full')}
        ${field('su-phone', 'Mobile number', `<input id="su-phone" class="field" type="tel" name="phone" autocomplete="tel" placeholder="0312 3456789" value="${esc(d.phone || '')}">`, '', 'We verify it with a code.')}
        ${field('su-city', 'City', `<select id="su-city" class="field" name="city">${cityOpts(S.city)}</select>`)}
        ${field('su-pass', 'Password', '<input id="su-pass" class="field" type="password" name="password" autocomplete="new-password">', 'full', 'At least 8 characters, including a number.')}
        <div class="full"><span class="flabel">Interests</span><div class="row-wrap" role="group" aria-label="Interests">${S.boot.categories.map((c) => `<label class="chip" style="cursor:pointer"><input type="checkbox" name="interests" value="${c.id}"${(d.interests || []).includes(c.id) ? ' checked' : ''}>${esc(c.short)}</label>`).join('')}</div><div class="fhint" id="su-interests-msg" data-hint="Pick at least one. We use these to sort your feed, nothing more.">Pick at least one. We use these to sort your feed, nothing more.</div></div>
        <label class="check full"><input type="checkbox" name="age16" id="su-age16"> I’m 16 or older. Under-18s need a parent or guardian to pay.</label>
        <label class="check full"><input type="checkbox" name="terms" id="su-terms"> I agree to the terms, refund rules and <a class="link" href="/safety/rules">community rules</a>.</label>
        <div class="full stack" style="gap:12px"><div id="su-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Continue</button><p class="muted" style="text-align:center;margin:0;font-size:14px">Already have an account? <a class="link" href="${esc(withNext('/login', nextPath()))}">Log in</a></p></div></form></div>`;
  }
  function viewLogin() {
    if (S.me) return viewSignup();
    return `<div class="wrap page-top auth"><h1 class="display h-md">Welcome <em>back.</em></h1><p class="lede" style="margin-top:12px">${nextPath() ? 'Log in to continue.' : 'Log in to see your plans and crews.'}</p>
      <form class="box stack" style="margin-top:24px" data-form="login" novalidate>${field('li-email', 'Email', '<input id="li-email" class="field" type="email" name="email" autocomplete="email">')}${field('li-pass', 'Password', '<input id="li-pass" class="field" type="password" name="password" autocomplete="current-password">')}
        <div id="li-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Log in</button><a class="btn btn-ghost btn-block" href="/reset">Forgot password?</a>
        ${['localhost', '127.0.0.1'].includes(location.hostname) ? `<p class="note">${ic('info')}Local demo accounts: demo@fomo.pk / demo12345 (member) and admin@fomo.pk / admin12345 (trust team).</p>` : ''}
        <p class="muted" style="text-align:center;margin:0;font-size:14px">New here? <a class="link" href="${esc(withNext('/signup', nextPath()))}">Create an account</a></p></form></div>`;
  }

  /** Two steps on one address: ask for a link, then (arriving from the link, /reset#token) choose a new password. */
  function viewReset() {
    if (location.hash.length > 1) {
      return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · new password</p><h1 class="display h-md">Choose a new <em>password.</em></h1><p class="lede">This link works once. Changing the password signs you out everywhere else.</p>
        <form class="box stack" data-form="reset" novalidate>${field('rs-pass', 'New password', '<input id="rs-pass" class="field" type="password" name="password" autocomplete="new-password">', '', 'At least 8 characters, including a number.')}<div id="rs-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Change password</button></form></div>`;
    }
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · find your account</p><h1 class="display h-md">Forgot your <em>password?</em></h1><p class="lede">Enter your email and we’ll make a one-time link that is valid for 30 minutes.</p>
      <form class="box stack" data-form="forgot" novalidate>${field('fg-email', 'Email', `<input id="fg-email" class="field" type="email" name="email" autocomplete="email" value="${esc(S.me ? S.me.email : '')}">`)}<div id="fg-done" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Send reset link</button><a class="btn btn-ghost btn-block" href="/login">Back to log in</a></form></div>`;
  }

  /* ================= Views: checkout ================= */
  function viewCheckout() {
    const co = S.checkout;
    if (!co) return `<div class="wrap page-top auth" style="text-align:center"><h1 class="display h-md">Nothing in <em>checkout.</em></h1><p class="lede" style="margin:14px auto 24px">Pick an event or a court first.</p><div class="row-wrap" style="justify-content:center"><a class="btn btn-primary" href="/discover">Find a plan</a><a class="btn btn-ghost" href="/venues">Book a court</a></div></div>`;
    if (!S.me) return gate('Sign in to book', 'Bookings are tied to a verified account, so hosts know who’s coming and you can manage your plans.', '/checkout');
    const free = co.total === 0, b = co.booking;
    const steps = free ? ['Review', 'Details', 'Done'] : ['Review', 'Details', 'Pay the host', 'Done'];
    let stepIdx;
    if (!b) stepIdx = co.step - 1;
    else if (b.status === 'awaiting_payment') stepIdx = 2;
    else stepIdx = steps.length - 1;
    const stepper = `<div class="steps" aria-label="Checkout progress">${steps.map((s, i) => `<span class="${i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''}"${i === stepIdx ? ' aria-current="step"' : ''}><b>${i < stepIdx ? '✓' : i + 1}</b>${s}</span>`).join('')}</div>`;
    const holdInfo = co.type === 'venue' && !b ? alertBox('warn', 'clock', 'Slot held for you: <span class="timer num" id="holdTimer">10:00</span>. If the timer runs out, the slot is released.') : '';
    let main = '';
    if (b && b.status === 'awaiting_payment') main = `<div class="box stack"><h2 class="h-sm">Your spot is reserved. Now pay ${esc(b.hostName || 'the host')}.</h2>${payBox(b)}</div>`;
    else if (b) main = confirmHTML(co);
    else if (co.step === 1) main = `<div class="box stack"><h2 class="h-sm">Review your ${co.type === 'venue' ? 'booking' : free ? 'RSVP' : 'spot'}</h2>${itemBlock(co)}<div class="row-wrap"><button class="btn btn-primary" data-act="co-next">Continue <span class="arr">→</span></button><button class="btn btn-ghost" data-act="co-cancel">Cancel</button></div></div>`;
    else {
      const p = S.me;
      main = `<form class="box form-grid" data-form="co-details" novalidate><h2 class="h-sm full">Who’s ${co.type === 'venue' ? 'booking' : 'going'}?</h2>
        ${field('cd-name', 'Name on the booking', `<input id="cd-name" class="field" name="name" value="${esc(co.name || p.name)}" autocomplete="name">`)}
        ${field('cd-phone', 'Mobile', `<input id="cd-phone" class="field" type="tel" name="phone" value="${esc(co.phone || p.phone)}" autocomplete="tel">`, '', 'Shared with the host so they can match your payment.')}
        ${field('cd-email', 'Email for the confirmation', `<input id="cd-email" class="field" type="email" name="email" value="${esc(co.email || p.email)}">`, 'full')}
        ${co.age ? `<label class="check full"><input type="checkbox" name="ageConfirmed" id="cd-ageConfirmed"> Everyone on this booking is ${co.age} or older and will bring a CNIC or B-form.</label><div class="full" id="cd-ageConfirmed-msg"></div>` : ''}
        ${free ? '' : `<label class="check full"><input type="checkbox" name="policy" id="cd-policy"> I’ll pay the host within 24 hours, and I’ve read their refund rule: ${esc(S.boot.refundPolicies[co.refund])}</label><div class="full" id="cd-policy-msg"></div>`}
        <div class="full" id="cd-err" aria-live="polite"></div>
        <div class="full row-wrap"><button class="btn btn-primary" type="submit" id="detailsBtn">${free ? 'Confirm RSVP' : 'Reserve my spot'} <span class="arr">→</span></button><button type="button" class="btn btn-ghost" data-act="co-back">Back</button></div></form>`;
    }
    const heading = b ? (b.status === 'awaiting_payment' ? 'Reserved. Now <em>pay the host.</em>' : b.status === 'confirmed' ? 'Booked. Now <em>show up.</em>' : 'Sent. Waiting for <em>the host.</em>') : 'Almost <em>there.</em>';
    return `<div class="wrap page-top"><p class="eyebrow" style="margin-bottom:10px">Checkout</p><h1 class="display h-lg" style="margin-bottom:20px">${heading}</h1>${stepper}
      ${free ? '' : `<div class="demo-banner" style="margin-bottom:22px">${ic('info')}<span><b>fomo doesn’t take payments.</b> You pay the host directly to their own account, then tell us the transaction ID. The host confirms they received it. No fees.</span></div>`}</div>
      <div class="wrap co"><div style="min-width:0" class="stack">${holdInfo}${main}</div><aside class="box stack" style="position:sticky;top:calc(var(--nav-h) + 20px)" aria-label="Order summary"><p class="eyebrow">Summary</p>${itemBlock(co, true)}
        <div class="stack" style="gap:8px"><div class="sumrow"><span class="muted">${esc(co.line)}</span><span class="num">${co.subtotal ? pkr(co.subtotal) : 'Free'}</span></div><div class="sumrow total"><span>${co.total ? 'You pay the host' : 'Total'}</span><span class="num">${co.total ? pkr(co.total) : 'Free'}</span></div><div class="sumrow"><span class="muted">fomo fee</span><span class="num">PKR 0</span></div></div><p class="note">${ic('refund')}${esc(S.boot.refundPolicies[co.refund])}</p></aside></div>`;
  }
  /** The host's payment details and the "I've paid" form. Shown only to the guest who reserved. */
  function payBox(b) {
    const p = b.payTo || {};
    const cash = p.method === 'Cash on arrival';
    const copyRow = (label, val, mono) => val ? `<div class="sumrow"><span class="muted">${label}</span><span class="row-wrap" style="gap:8px;flex-wrap:nowrap"><b class="${mono ? 'mono' : ''}" style="font-size:${mono ? 14 : 14.5}px">${esc(val)}</b><button type="button" class="copy-btn" data-act="copy" data-text="${esc(val)}" aria-label="Copy ${label.toLowerCase()}">Copy</button></span></div>` : '';
    const deadline = b.payBy ? `${dayLabel(b.payBy)}, ${fTime.format(b.payBy)}` : '';
    return `<div class="paybox">
      ${b.hostNote ? alertBox('warn', 'alert', `<b>Message from the host:</b> ${esc(b.hostNote)}`) : ''}
      <div class="pb-amount"><span>Amount</span><b class="num">${pkr(b.total)}</b><button type="button" class="copy-btn" data-act="copy" data-text="${b.total}">Copy</button></div>
      <div class="stack" style="gap:10px">
        <div class="sumrow"><span class="muted">Pay with</span><b>${esc(p.method || 'Ask the host')}</b></div>
        ${copyRow('Account title', p.accountTitle)}${copyRow(p.method === 'Bank transfer' ? 'Account / IBAN' : 'Number', p.accountNumber, true)}${p.bank ? `<div class="sumrow"><span class="muted">Bank</span><b>${esc(p.bank)}</b></div>` : ''}
        ${copyRow('Reference to add', b.ref, true)}
      </div>
      ${p.note ? `<p class="note" style="margin:0">${ic('info')}${esc(p.note)}</p>` : ''}
      <p class="note" style="margin:0">${ic('clock')}${cash ? `Pay ${esc(b.hostName || 'the host')} in cash when you arrive. Confirm below so your spot is kept` : `Pay and mark it as sent by <b>${esc(deadline)}</b>, or the spot is released`}. fomo never sees or holds this money.</p>
      <form class="stack" data-form="mark-paid" data-ref="${esc(b.ref)}" novalidate style="gap:12px;border-top:1px dashed var(--line-2);padding-top:16px">
        ${cash ? '<input type="hidden" name="txnId" value="CASH ON ARRIVAL">' : `<div class="form-grid" style="gap:12px">${field('mp-txn-' + b.ref, 'Transaction ID', `<input id="mp-txn-${esc(b.ref)}" class="field mono" name="txnId" maxlength="40" placeholder="From your JazzCash, Easypaisa or bank app" autocomplete="off">`, '', 'The host uses this to find your payment.')}${field('mp-from-' + b.ref, 'Sent from (optional)', `<input id="mp-from-${esc(b.ref)}" class="field" name="from" maxlength="60" placeholder="Your name or number">`)}</div>`}
        <div id="mp-err-${esc(b.ref)}" class="mp-err" aria-live="polite"></div>
        <div class="row-wrap"><button class="btn btn-primary" type="submit">${cash ? 'I’ll pay cash on arrival' : 'I’ve paid, tell the host'} <span class="arr">→</span></button></div>
      </form></div>`;
  }
  function itemBlock(co, small) {
    const cat = co.type === 'venue' ? 'sports' : (EV[co.itemId] ? EV[co.itemId].cat : 'community');
    return `<div class="row-wrap" style="flex-wrap:nowrap;gap:14px;align-items:flex-start"><div class="art" style="width:${small ? 72 : 120}px;aspect-ratio:4/3;flex:none;border-radius:14px">${aura(cat, co.itemId, '')}</div><div style="min-width:0"><b class="h-sm" style="font-size:${small ? 15 : 19}px">${esc(co.title)}</b><p class="muted" style="margin:6px 0 0;font-size:13.5px">${fLong.format(co.whenTs)} · ${fTime.format(co.whenTs)} PKT<br>${esc(co.place)}</p></div></div>`;
  }
  const BOOKING_TAG = { awaiting_payment: ['tag-warn', 'Awaiting your payment'], payment_sent: ['tag-violet', 'Paid · host to confirm'], confirmed: ['tag-green', 'Confirmed'], cancelled: ['tag-red', 'Cancelled'], declined: ['tag-red', 'Released by host'], expired: ['tag', 'Expired'] };
  function confirmHTML(co) {
    const b = co.booking;
    const cat = co.type === 'venue' ? 'sports' : (EV[co.itemId] ? EV[co.itemId].cat : 'community');
    const ok = b.status === 'confirmed';
    const msg = ok ? `<b>${co.total === 0 ? 'You’re on the list.' : 'Booked. Now show up.'}</b> Reference <span class="mono">${esc(b.ref)}</span>.`
      : `<b>Payment sent.</b> ${esc(b.hostName || 'The host')} will check transaction <span class="mono">${esc(b.payment ? b.payment.txnId : '')}</span> and confirm your spot. You’ll see it change in My plans.`;
    return `<div class="stack" style="gap:22px">${alertBox(ok ? 'ok' : 'info', ok ? 'check' : 'clock', msg)}
      <div class="ticket"><div class="tmain">${aura(cat, b.ref, '')}<div class="tinfo"><p class="eyebrow">${co.type === 'venue' ? 'Court booking' : 'Your spot'} · ${esc(BOOKING_TAG[b.status] ? BOOKING_TAG[b.status][1] : b.status)}</p><b style="font:700 26px/1.05 var(--f-sans);letter-spacing:-.04em">${esc(b.title)}</b><span style="font-size:14px">${fLong.format(b.whenTs)} · ${fTime.format(b.whenTs)} PKT</span><span style="font-size:14px" class="muted">${esc(b.place)}</span><span class="mono" style="margin-top:6px">${esc(b.ref)} · ${esc(b.line)}</span></div></div><div class="tside">${qrSVG(b.ref)}<span class="mono" style="font-size:10.5px">Show at entry</span></div></div>
      <div class="row-wrap"><a class="btn btn-primary" href="/account/bookings">See my plans</a><a class="btn btn-ghost" href="/discover">Find another plan</a></div>
      <p class="note">${ic('cal')}Cancel from My plans under the host’s rule shown above. Refunds come from the host, the same way you paid.</p></div>`;
  }
  let holdTimer = null;
  function tickHold() {
    clearInterval(holdTimer);
    holdTimer = setInterval(() => {
      const co = S.checkout;
      if (!S.hold || !co || co.booking || co.type !== 'venue') { clearInterval(holdTimer); return; }
      const ms = S.hold.expiresAt - Date.now();
      if (ms <= 0) { clearInterval(holdTimer); const vid = co.itemId; S.hold = null; S.checkout = null; S.av = {}; toast('Your hold ran out and the slot was released.', 'clock'); nav('/venues/' + vid); return; }
      const el = $('#holdTimer'); if (el) el.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    }, 500);
  }

  /* ================= Views: account ================= */
  function viewAccount(tab) {
    if (!S.me) return gate('Sign in to see your plans', 'Your tickets, saved plans and crews live in your account.', '/account' + (tab && tab !== 'profile' ? '/' + tab : ''));
    const p = S.me, now = Date.now();
    const all = S.bookings || [];
    const live = (b) => ['awaiting_payment', 'payment_sent', 'confirmed'].includes(b.status);
    const upcoming = all.filter((b) => live(b) && b.whenTs > now);
    const history = all.filter((b) => !live(b) || b.whenTs <= now).reverse();
    const toPay = upcoming.filter((b) => b.status === 'awaiting_payment');
    const saved = p.saved.map((id) => EV[id]).filter(Boolean);
    const myCrews = CREWS.filter((c) => p.joined.includes(c.id));
    const tabs = [['profile', 'Profile'], ['bookings', 'My plans'], ['saved', 'Saved'], ['crews', 'Crews'], ['settings', 'Settings']];
    let body = '';
    if (tab === 'bookings') {
      body = `${toPay.length ? alertBox('warn', 'money', `<b>${toPay.length} reservation${toPay.length === 1 ? '' : 's'} waiting for your payment.</b> Pay the host and add the transaction ID, or the spot is released.`) + '<div style="height:16px"></div>' : ''}<h2 class="h-sm" style="margin-bottom:14px">Upcoming</h2>${upcoming.length ? `<div class="stack">${upcoming.map(bookingRow).join('')}</div>` : '<div class="empty"><p class="display">Nothing booked <em>yet.</em></p><p class="muted" style="margin:0">Your next plan is closer than you think.</p><a class="btn btn-primary btn-sm" href="/discover">Find a plan</a></div>'}${history.length ? `<h2 class="h-sm" style="margin:36px 0 14px">History</h2><div class="stack">${history.map(bookingRow).join('')}</div>` : ''}`;
    } else if (tab === 'saved') {
      body = saved.length ? `<div class="grid-cards">${saved.map((e) => eventCard(e)).join('')}</div>` : '<div class="empty"><p class="display">Nothing <em>saved.</em></p><p class="muted" style="margin:0">Tap the heart on any plan to keep it here.</p><a class="btn btn-primary btn-sm" href="/discover">Browse plans</a></div>';
    } else if (tab === 'crews') {
      body = myCrews.length ? `<div class="grid-cards">${myCrews.map(crewCard).join('')}</div>` : '<div class="empty"><p class="display">No crews <em>yet.</em></p><p class="muted" style="margin:0">Meet your new weekend crew.</p><a class="btn btn-primary btn-sm" href="/crews">Find a crew</a></div>';
    } else if (tab === 'settings') {
      const row = (k, t, d) => `<div class="setrow"><span><b>${t}</b><br><span class="muted" style="font-size:13.5px">${d}</span></span><label class="toggle"><input type="checkbox" data-act="pref" data-k="${k}"${p.prefs[k] ? ' checked' : ''} aria-label="${t}"><i></i></label></div>`;
      body = `<div class="box">${row('publicProfile', 'Public profile', 'Hosts and crew members can see your name, interests and crews.')}${row('showAttendance', 'Show me on “who’s going”', 'Off: you’re counted, but your initial isn’t shown.')}${row('reminders', 'Reminders', 'A reminder 24 hours before each plan (needs an email or SMS service).')}
        <div class="setrow" style="border-bottom:0"><span><b>Sign out</b></span><button class="btn btn-ghost btn-sm" data-act="logout">${ic('logout')}Sign out</button></div></div>
        <div class="box" style="margin-top:16px;border-color:#F5C9C5"><b>Delete my account</b><p class="muted" style="font-size:14px;margin:6px 0 14px">Deletes your account and saved plans, removes you from crews, and cancels upcoming bookings under their refund rules. Past bookings stay with the organizer, without your name.</p><div id="delZone"><button class="btn btn-ghost btn-sm" style="color:var(--red)" data-act="del-ask">${ic('trash')}Delete my account</button></div></div>`;
    } else {
      body = `<div class="box stack"><div class="row-wrap" style="gap:18px"><span class="big-av" style="width:76px;height:76px;font-size:26px;background:${avatarBg(p.name)}">${esc(initials(p.name))}</span><div><b class="display h-md" style="font-size:30px">${esc(p.name)}</b><div class="row-wrap" style="gap:12px;margin-top:6px"><span class="vbadge">${ic('check')}Mobile verified</span>${p.idVerified ? `<span class="vbadge">${ic('shield')}ID verified</span>` : `<span class="vbadge pending">${ic('shieldQ')}ID not verified (needed to host paid events)</span>`}</div><span class="muted" style="font-size:13.5px">${esc(cityName(p.city))} · joined ${fDm.format(p.createdAt)}${p.role === 'admin' ? ' · trust team' : ''}</span></div></div>
        <div><p class="eyebrow" style="margin-bottom:10px">Interests</p><div class="row-wrap">${p.interests.map((i) => `<span class="chip" style="cursor:default">${ic(i)}${esc(CAT[i] ? CAT[i].short : i)}</span>`).join('')}</div></div>
        <div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="kpi"><span>Upcoming</span><b class="num">${upcoming.length}</b></div><div class="kpi"><span>Crews</span><b class="num">${myCrews.length}</b></div><div class="kpi"><span>Saved</span><b class="num">${saved.length}</b></div></div></div>
        <div class="split2" style="margin-top:16px"><a class="box dual" href="/discover"><span class="dual-ic">${ic('ticket')}</span><span><b class="h-sm">Join a plan</b><br><span class="muted" style="font-size:14px">Events, crews and courts${S.loc ? ' near ' + esc(locLabel()) : ' in ' + esc(cityNames())}.</span></span><span class="arr">→</span></a><a class="box dual" href="/host"><span class="dual-ic">${ic('plus')}</span><span><b class="h-sm">Host a plan</b><br><span class="muted" style="font-size:14px">List an event, take RSVPs or payments to your own account.</span></span><span class="arr">→</span></a></div>
        ${upcoming[0] ? `<h2 class="h-sm" style="margin:30px 0 14px">Next up</h2>${bookingRow(upcoming[0])}` : ''}
        <h2 class="h-sm" style="margin:30px 0 6px">Picked for your interests</h2><p class="muted" style="margin:0 0 16px;font-size:13.5px">Based only on the interests you chose, soonest first.</p><div class="grid-cards">${S.boot.events.filter((e) => p.interests.includes(e.cat)).slice(0, 4).map((e) => eventCard(e)).join('')}</div>`;
    }
    return `<div class="wrap page-top"><p class="eyebrow" style="margin-bottom:10px">Your account</p><h1 class="display h-xl">Hi, <em>${esc(p.name.split(' ')[0])}.</em></h1><div class="tabs" role="tablist" data-glide="acct" style="margin:26px 0 28px">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="go" data-to="/account${k === 'profile' ? '' : '/' + k}">${l}</button>`).join('')}</div><div style="padding-bottom:90px">${body}</div></div>`;
  }
  function bookingRow(b) {
    const now = Date.now();
    const cancellable = ['awaiting_payment', 'payment_sent', 'confirmed'].includes(b.status) && b.whenTs > now;
    const cat = b.type === 'venue' ? 'sports' : (EV[b.itemId] ? EV[b.itemId].cat : 'community');
    let [tc, tl] = BOOKING_TAG[b.status] || ['tag', b.status];
    if (b.status === 'confirmed' && b.whenTs <= now) { tc = 'tag-ink'; tl = 'Attended'; }
    const open = S.payOpen === b.ref;
    const payBtn = b.status === 'awaiting_payment' ? `<button class="btn btn-primary btn-sm" data-act="pay-toggle" data-ref="${esc(b.ref)}" aria-expanded="${open}">${open ? 'Hide details' : 'Pay the host'}</button>` : '';
    return `<div class="box brow"><div class="brow-main"><div class="art" style="aspect-ratio:4/3;border-radius:14px">${aura(cat, b.ref, '')}</div><div style="min-width:0"><div class="row-wrap" style="gap:8px"><span class="tag ${tc}">${esc(tl)}</span><span class="mono muted">${esc(b.ref)}</span></div><b style="display:block;margin-top:6px">${esc(b.title)}</b><span class="muted" style="font-size:13.5px">${fDay.format(b.whenTs)} · ${fTime.format(b.whenTs)} · ${esc(b.line)} · ${b.total ? pkr(b.total) : 'Free'}${b.hostName && b.total ? ` · pay ${esc(b.hostName)}` : ''}</span>
      ${b.status === 'awaiting_payment' && b.payBy ? `<br><span style="font-size:13px;color:var(--amber)">Pay by ${esc(dayLabel(b.payBy))}, ${fTime.format(b.payBy)} or the spot is released</span>` : ''}
      ${b.status === 'payment_sent' && b.payment ? `<br><span style="font-size:13px;color:var(--violet-dark)">Transaction ${esc(b.payment.txnId)} sent · waiting for the host to confirm</span>` : ''}
      ${b.hostNote && b.status !== 'awaiting_payment' ? `<br><span style="font-size:13px;color:var(--muted)">${esc(b.hostNote)}</span>` : ''}
      ${b.refundNote ? `<br><span style="font-size:13px;color:var(--violet-dark)">${esc(b.refundNote)}</span>` : ''}</div>
      <div id="cx-${esc(b.ref)}" class="row-wrap" style="gap:6px;justify-content:flex-end">${payBtn}${cancellable ? `<button class="btn btn-ghost btn-sm" data-act="cx-ask" data-ref="${esc(b.ref)}">Cancel</button>` : ''}${b.status === 'confirmed' && b.whenTs <= now ? (b.reviewed ? starsOf(b.reviewed) : `<button class="btn btn-ghost btn-sm" data-act="rv-ask" data-ref="${esc(b.ref)}">Leave a review</button>`) : ''}</div></div><div id="rv-${esc(b.ref)}"></div>
      ${open ? `<div style="margin-top:14px">${payBox(b)}</div>` : ''}</div>`;
  }

  /* ================= Views: organizer portal ================= */
  const PAY_METHODS = ['JazzCash', 'Easypaisa', 'Raast', 'Bank transfer', 'Cash on arrival'];
  /** "How guests pay you" fields, shared by the create form and the payment-details form. */
  function payoutFields(px, p) {
    p = p || {};
    const m = p.method || 'JazzCash';
    return `${field(px + '-pm', 'Guests pay you by', `<select id="${px}-pm" class="field" name="payoutMethod" data-act-change="pm-method">${PAY_METHODS.map((x) => `<option${x === m ? ' selected' : ''}>${x}</option>`).join('')}</select>`)}
      ${field(px + '-pt', 'Account holder name', `<input id="${px}-pt" class="field" name="payoutTitle" maxlength="60" value="${esc(p.accountTitle || '')}" placeholder="As it appears in the app or bank">`, 'pm-acct' + (m === 'Cash on arrival' ? ' is-hidden' : ''))}
      ${field(px + '-pn', m === 'Bank transfer' ? 'Account number or IBAN' : 'Wallet / Raast number', `<input id="${px}-pn" class="field mono" name="payoutNumber" maxlength="40" value="${esc(p.accountNumber || '')}" placeholder="${m === 'Bank transfer' ? 'PK36 XXXX 0000 0000 0000 0000' : '0312 3456789'}">`, 'pm-acct' + (m === 'Cash on arrival' ? ' is-hidden' : ''))}
      ${field(px + '-pb', 'Bank', `<input id="${px}-pb" class="field" name="payoutBank" maxlength="40" value="${esc(p.bank || '')}" placeholder="Meezan, HBL, UBL…">`, 'pm-bank' + (m === 'Bank transfer' ? '' : ' is-hidden'))}
      ${field(px + '-pnote', 'Note for guests (optional)', `<input id="${px}-pnote" class="field" name="payoutNote" maxlength="200" value="${esc(p.note || '')}" placeholder="Add your booking reference in the message">`, 'full')}`;
  }
  const readPayoutForm = (f) => ({ method: F(f, 'payoutMethod').value, accountTitle: F(f, 'payoutTitle').value, accountNumber: F(f, 'payoutNumber').value, bank: F(f, 'payoutBank').value, note: F(f, 'payoutNote').value });
  function payoutSummary(p) {
    if (!p) return '<span class="muted">Not added yet. You need this before listing a paid event.</span>';
    return `<b>${esc(p.method)}</b>${p.method === 'Cash on arrival' ? '' : ` · ${esc(p.accountTitle)} · <span class="mono">${esc(p.accountNumber)}</span>${p.bank ? ' · ' + esc(p.bank) : ''}`}`;
  }

  /* ================= Views: hosting (every member can host) ================= */
  function viewHost(tab, sub) {
    if (!S.me) return gate('Sign in to host', 'Every fomo account can join plans and host them. Sign in, list your event, and guests pay you directly.', '/host' + (tab && tab !== 'overview' ? '/' + tab : ''));
    const tabs = [['overview', 'Overview'], ['events', 'My listings'], ['guests', 'Guests and payments'], ['create', 'List an event'], ['venue', 'List a venue']];
    const isAdmin = S.me.role === 'admin';
    const editing = tab === 'edit' ? (S.hostEvents || []).find((e) => e.id === sub) : null;
    let body = '';
    if (tab === 'events') {
      const mine = S.hostEvents || [];
      body = (mine.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Event</th><th>Date</th><th>Guests</th><th>Guests pay by</th><th>Status</th><th>Actions</th></tr></thead><tbody>${mine.map((e) => { const pct = e.cap ? Math.round(e.taken / e.cap * 100) : 0; return `<tr><td><b>${e.status === 'published' ? `<a href="/events/${e.id}" style="text-decoration:none">${esc(e.title)}</a>` : esc(e.title)}</b><br><span class="muted" style="font-size:12.5px">${e.free ? 'Free RSVP' : pkr(e.minPrice)} · ${esc(e.area)}</span></td><td class="num">${fDay.format(e.ts)}</td><td><div class="row-wrap" style="flex-wrap:nowrap;gap:10px"><div class="bar-mini" style="flex:1"><i style="width:${pct}%"></i></div><span class="num muted" style="font-size:12.5px">${e.taken}/${e.cap}</span></div></td><td>${e.free ? '<span class="muted">—</span>' : esc(e.payout ? e.payout.method : 'Missing')}</td><td>${statusTag(e.status)}</td><td><div class="row-wrap row-acts" id="ev-${esc(e.id)}">${e.ts > Date.now() ? `<a class="btn btn-ghost btn-sm" href="/host/edit/${encodeURIComponent(e.id)}" aria-label="Edit ${esc(e.title)}">Edit</a>` : ''}<button class="btn btn-ghost btn-sm" data-act="ev-ask" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.title)}">Remove</button></div></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty"><p class="display">No listings <em>yet.</em></p><p class="muted" style="margin:0">Your first event is one form away.</p><a class="btn btn-primary btn-sm" href="/host/create">List an event</a></div>') +
        `<p class="note" style="margin-top:16px">${ic('info')}New listings, and edits to what guests read, are checked by the fomo admin before they go public${isAdmin ? '' : ' (locally: log in as admin@fomo.pk to approve)'}.</p>`;
    } else if (tab === 'guests') {
      const all = S.hostBookings || [];
      const groups = [['payment_sent', 'Check your account and confirm', 'These guests say they’ve paid. Confirm once you see the money.'], ['awaiting_payment', 'Reserved, not paid yet', 'Spots are held for 24 hours, then released automatically.'], ['confirmed', 'Confirmed', ''], ['closed', 'Cancelled, released or expired', '']];
      const inGroup = (g, b) => (g === 'closed' ? ['cancelled', 'declined', 'expired'].includes(b.status) : b.status === g);
      body = (isAdmin ? alertBox('info', 'shield', 'As the admin you also handle payments for the <b>sample listings</b>, which have no owner account. Members’ listings are handled by the members who posted them.') + '<div style="height:16px"></div>' : '') +
        (all.length ? groups.map(([g, title, sub]) => { const rows = all.filter((b) => inGroup(g, b)); if (!rows.length) return ''; return `<h2 class="h-sm" style="margin:26px 0 4px">${title} <span class="muted num">· ${rows.length}</span></h2>${sub ? `<p class="muted" style="margin:0 0 12px;font-size:13.5px">${sub}</p>` : '<div style="height:10px"></div>'}<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Guest</th><th>Plan</th><th class="num">Amount</th><th>Transaction</th><th>Action</th></tr></thead><tbody>${rows.map(guestRow).join('')}</tbody></table></div>`; }).join('')
          : '<div class="empty"><p class="display">No guests <em>yet.</em></p><p class="muted" style="margin:0">When someone reserves a spot on your listing, they show up here.</p><a class="btn btn-primary btn-sm" href="/host/create">List an event</a></div>');
    } else if (tab === 'edit' && !editing) {
      body = '<div class="empty"><p class="display">Listing <em>not found.</em></p><p class="muted">It may have been removed, or it belongs to another account.</p><a class="btn btn-primary btn-sm" href="/host/events">My listings</a></div>';
    } else if (tab === 'create' || tab === 'edit') {
      const d = editing || { title: '', cat: '', city: S.city, area: '', place: '', cap: 30, age: 0, minPrice: 0, desc: '', refund: 'full48', taken: 0 };
      const locked = d.taken > 0 ? ' disabled' : ''; // people booked this time and price; the server enforces it too
      const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('');
      const areas = S.boot.areas[d.city] || S.boot.areas[(liveCities()[0] || {}).id] || [];
      const myCrews = CREWS.filter((c) => c.ownerId === S.me.id && c.status === 'published'), forCrew = editing ? d.crewId : new URLSearchParams(location.search).get('crew');
      body = `${editing ? `<h2 class="h-sm">Edit “${esc(d.title)}”</h2>${locked ? alertBox('info', 'info', `<b>${plural(d.taken, 'spot')} booked.</b> The time, price and refund rule are fixed, because people agreed to them. Everything else can change.`) : ''}` : ''}<div class="split2 host-form"><form class="box form-grid" data-form="host-create"${editing ? ` data-edit="${esc(d.id)}"` : ''} novalidate>
        ${field('hc-title', 'Event title', `<input id="hc-title" class="field" name="title" maxlength="70" placeholder="Sunset Sketch Club" value="${esc(d.title)}">`, 'full')}
        ${field('hc-cat', 'Category', `<select id="hc-cat" class="field" name="cat">${opt(S.boot.categories.map((c) => [c.id, esc(c.name)]), d.cat)}</select>`)}
        ${field('hc-city', 'City', `<select id="hc-city" class="field" name="city" data-act-change="hc-city">${cityOpts(d.city)}</select>`)}
        ${field('hc-area', 'Area or sector', `<input id="hc-area" class="field" name="area" maxlength="40" placeholder="F-10 Markaz" list="hc-areas" value="${esc(d.area)}"><datalist id="hc-areas">${areas.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>`)}
        ${field('hc-place', 'Venue or meeting point', `<input id="hc-place" class="field" name="place" maxlength="80" placeholder="Studio Rang" value="${esc(d.place)}">`)}
        <div class="full pin-row"><input type="hidden" name="lat" value="${d.pinned ? d.lat : ''}"><input type="hidden" name="lng" value="${d.pinned ? d.lng : ''}"><button type="button" class="btn btn-ghost btn-sm" data-act="hc-pin">${ic('pin')}Pin exact location (I’m there now)</button><span class="muted" id="hc-pin-msg" style="font-size:13px">${d.pinned ? 'An exact pin is saved. <button type="button" class="link" data-act="hc-unpin">Remove pin</button>' : 'Optional. Without a pin, “near me” uses the area you typed.'}</span></div>
        ${field('hc-date', 'Date', `<input id="hc-date" class="field" type="date" name="date" min="${ymd(dayStart(1))}" value="${editing ? ymd(d.ts) : ''}"${locked}>`)}
        ${field('hc-time', 'Start time (PKT)', `<input id="hc-time" class="field" type="time" name="time" value="${editing ? new Date(d.ts + PKT).toISOString().slice(11, 16) : '19:00'}"${locked}>`)}
        ${field('hc-hours', 'Duration (hours)', `<input id="hc-hours" class="field num" type="number" name="hours" min="1" max="12" value="${editing ? (d.endTs - d.ts) / 3600e3 : 2}"${locked}>`)}
        ${field('hc-price', 'Price per person (PKR)', `<input id="hc-price" class="field num" type="number" name="price" min="0" step="50" value="${d.minPrice}"${locked}>`, '', '0 makes it a free RSVP.')}
        ${field('hc-cap', 'Capacity', `<input id="hc-cap" class="field num" type="number" name="cap" min="2" max="5000" value="${d.cap}">`)}
        ${field('hc-age', 'Age limit', `<select id="hc-age" class="field" name="age">${opt([[0, 'All ages'], [16, '16+'], [18, '18+ (ID checked)']], d.age)}</select>`)}
        <fieldset class="full payfs${d.minPrice > 0 ? '' : ' is-hidden'}" id="hc-payfs"><legend>How guests pay you</legend><p class="muted" style="margin:0 0 12px;font-size:13.5px">fomo doesn’t take payments. Guests who reserve see these details, pay you directly, and send you the transaction ID. You confirm it. No fees.</p><div class="form-grid">${payoutFields('hc', d.payout || S.me.payout)}
          ${field('hc-refund', 'Your refund rule', `<select id="hc-refund" class="field" name="refund"${locked}>${opt([['full48', 'Full refund to 48h, 50% to 24h'], ['full24', 'Full refund to 24h']], d.refund)}</select>`, 'full')}</div></fieldset>
        ${myCrews.length ? field('hc-crew', 'Crew (optional)', `<select id="hc-crew" class="field" name="crewId"><option value="">Not for a crew</option>${myCrews.map((c) => `<option value="${esc(c.id)}"${c.id === forCrew ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`, 'full', 'The plan shows up on your crew’s page.') : ''}
        ${field('hc-desc', 'Description', `<textarea id="hc-desc" class="field" name="desc" maxlength="600" placeholder="What happens, who it’s for, what to bring.">${esc(d.desc)}</textarea>`, 'full', 'At least 40 characters.')}
        ${field('hc-permit', 'Venue licence or NOC', '<input id="hc-permit" class="field" type="file" name="permit" accept=".pdf,.jpg,.jpeg,.png">', 'full', (d.permitFile ? 'A permit is on file; upload only to replace it. ' : '') + 'Needed for Music & Nightlife, 18+ events and anything over 300 people. PDF, JPG or PNG under 2 MB. Stored privately; only the admin can see it.')}
        <label class="check full"><input type="checkbox" name="policy" id="hc-policy"> No alcohol, drugs, gambling or unlicensed night events. I have permission to use this venue.</label><div class="full" id="hc-policy-msg"></div>
        <div class="full stack" style="gap:12px"><div id="hc-err" aria-live="polite"></div><div class="row-wrap"><button class="btn btn-primary" type="submit" id="hcBtn">${editing ? 'Save changes' : 'Submit listing'}</button>${editing ? '<a class="btn btn-ghost" href="/host/events">Cancel</a>' : ''}<span class="muted" style="font-size:13px">${editing ? 'If guests will read something new, the admin checks it again before it is public.' : 'The admin checks it once, then it goes public.'}</span></div></div></form>
        <div style="position:sticky;top:calc(var(--nav-h) + 20px)"><p class="eyebrow" style="margin-bottom:12px">Live preview</p><div id="hcPreview">${previewCard(editing ? { ...d, date: ymd(d.ts), price: d.minPrice, time: new Date(d.ts + PKT).toISOString().slice(11, 16) } : {})}</div></div></div>`;
    } else if (tab === 'venue') {
      let cal = '';
      if (isAdmin && S.boot.venues.length) {
        const v = VEN[S.calVenue] || S.boot.venues[0];
        let grid = `<div class="cal" role="grid" aria-label="Seven-day calendar for ${esc(v.courts[0])}"><div></div>${[0, 1, 2, 3, 4, 5, 6].map((o) => `<div class="h">${o === 0 ? 'Today' : fDay.format(dayStart(o) + 12 * 3600e3)}</div>`).join('')}`;
        for (let h = v.open; h < v.close; h++) {
          grid += `<div class="t">${hourLabel(h)}</div>`;
          for (let o = 0; o < 7; o++) { const st = slotState(v, 0, o, h); grid += `<div class="c ${st === 'booked' || st === 'held' || st === 'yours' ? 'b' : st === 'past' ? '' : 'f'}" title="${st}"></div>`; }
        }
        grid += '</div>';
        cal = `<h2 class="h-sm" style="margin:32px 0 12px">Venue calendars <span class="muted">· admin</span></h2><div class="row-wrap" style="margin-bottom:12px"><label for="calv" class="flabel" style="margin:0">Venue</label><select id="calv" class="field" data-act-change="cal-venue" style="width:auto">${S.boot.venues.map((x) => `<option value="${x.id}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div><div class="tbl-wrap" style="padding:14px">${grid}</div>`;
      }
      body = `<form class="box form-grid" data-form="venue-request" novalidate><div class="full"><p class="eyebrow" style="margin-bottom:6px">Own a padel court, futsal pitch or studio?</p><p class="h-sm">List your venue on fomo.</p><p class="muted" style="margin:6px 0 0;font-size:14px">We set up your slot calendar with you. Players reserve slots and pay you directly to your own JazzCash, Easypaisa or bank account; you confirm each payment from Guests and payments. No commission.</p></div>
          ${field('vr-name', 'Venue name', '<input id="vr-name" class="field" name="name" maxlength="60">')}${field('vr-phone', 'Contact mobile', '<input id="vr-phone" class="field" type="tel" name="phone" placeholder="0312 3456789">')}
          ${field('vr-sport', 'Sport', `<select id="vr-sport" class="field" name="sport">${sportList().map((x) => `<option>${esc(x)}</option>`).join('')}<option>Other</option></select>`)}${field('vr-area', 'Area', '<input id="vr-area" class="field" name="area" placeholder="G-11 Markaz">')}
          <div class="full stack" style="gap:10px"><div id="vr-done" aria-live="polite"></div><div><button class="btn btn-primary" type="submit">Request a call</button></div></div></form>${cal}`;
    } else {
      const o = S.hostOverview || { listings: 0, live: 0, inReview: 0, guests: 0, toConfirm: 0, awaiting: 0, received: 0 };
      const next = (S.hostEvents || []).filter((e) => e.status === 'published' && e.ts > Date.now()).slice(0, 3);
      body = `${o.toConfirm ? alertBox('warn', 'money', `<b>${o.toConfirm} guest${o.toConfirm === 1 ? ' says they have' : 's say they have'} paid you.</b> Check your account and confirm. <a class="link" href="/host/guests">Open guests and payments</a>`) : ''}
        <div class="kpis" style="margin:16px 0"><div class="kpi"><span>Live listings</span><b class="num">${o.live}</b><em>${o.inReview} in review</em></div><div class="kpi"><span>Guests</span><b class="num">${o.guests}</b><em>reserved or confirmed</em></div><div class="kpi"><span>To confirm</span><b class="num">${o.toConfirm}</b><em>${o.awaiting} not paid yet</em></div><div class="kpi"><span>Received</span><b class="num">${pkr(o.received)}</b><em>straight to your account</em></div></div>
        <div class="split2" style="grid-template-columns:1.3fr 1fr;align-items:start">
          <div class="box stack" style="gap:12px"><div class="row-wrap" style="justify-content:space-between"><b>Coming up</b><a class="btn btn-primary btn-sm" href="/host/create">${ic('plus')}List an event</a></div>${next.length ? next.map((e) => `<a class="hostcard" href="/events/${e.id}">${aura(e.cat, e.id, '', '', 'width:52px;height:52px;border-radius:14px;flex:none')}<span><b>${esc(e.title)}</b><br><span class="muted" style="font-size:13px">${whenLine(e)} · ${e.taken}/${e.cap} going</span></span></a>`).join('') : `<p class="muted" style="margin:0">Nothing live yet. ${o.inReview ? 'Your listing is with the admin for a quick check.' : 'List something small: a run, a book club, a padel social.'}</p>`}</div>
          <form class="box stack" data-form="payout" novalidate style="gap:12px"><b>How guests pay you</b><p class="muted" style="margin:0;font-size:13.5px">Shown only to people who reserve one of your paid spots. Used for new listings; you can change it any time.</p><div id="payoutNow" style="font-size:14px">${payoutSummary(S.me.payout)}</div>
            <details${S.me.payout ? '' : ' open'}><summary class="link" style="cursor:pointer;font-size:14px">${S.me.payout ? 'Change details' : 'Add details'}</summary><div class="form-grid" style="margin-top:12px">${payoutFields('po', S.me.payout)}<div class="full" id="po-err" aria-live="polite"></div><div class="full"><button class="btn btn-ink btn-sm" type="submit">Save payment details</button></div></div></details></form></div>`;
    }
    return `<div class="wrap page-top"><div class="sec-head" style="margin-bottom:6px"><div><p class="eyebrow" style="margin-bottom:10px">Your hosting · same account you join plans with</p><h1 class="display h-xl">Host something.<br><em>Get paid directly.</em></h1></div><a class="btn btn-ghost" href="/account/bookings">Plans I’m going to</a></div>
      <div class="tabs" role="tablist" data-glide="host" style="margin:24px 0 28px">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k || (tab === 'edit' && k === 'events')}" data-act="go" data-to="/host${k === 'overview' ? '' : '/' + k}">${l}${k === 'guests' && S.hostOverview && S.hostOverview.toConfirm ? ` <span class="badge-n">${S.hostOverview.toConfirm}</span>` : ''}</button>`).join('')}</div><div style="padding-bottom:90px">${body}</div></div>`;
  }
  function guestRow(b) {
    const g = b.guest || { name: 'Former member', phone: '', email: '' };
    const act = (a, l, cls) => `<button class="btn btn-sm ${cls}" data-act="host-decide" data-ref="${esc(b.ref)}" data-a="${a}">${l}</button>`;
    let actions = '';
    if (b.status === 'payment_sent') actions = act('confirm', 'Confirm received', 'btn-primary') + act('not_received', 'Not received', 'btn-ghost');
    else if (b.status === 'awaiting_payment') actions = act('confirm', 'Mark as paid', 'btn-ghost') + act('release', 'Release spot', 'btn-ghost');
    else if (b.status === 'confirmed' && b.whenTs > Date.now()) actions = '<span class="tag tag-green">Confirmed</span>';
    else actions = statusTag(b.status);
    return `<tr><td><b>${esc(g.name)}</b><br><span class="muted mono" style="font-size:12px">${esc(g.phone || '')}</span>${g.email ? `<br><span class="muted" style="font-size:12px">${esc(g.email)}</span>` : ''}</td><td>${esc(b.title)}<br><span class="muted" style="font-size:12.5px">${fDay.format(b.whenTs)} · ${esc(b.line)} · <span class="mono">${esc(b.ref)}</span></span></td><td class="num">${b.total ? pkr(b.total) : 'Free'}</td>
      <td>${b.payment ? `<span class="mono">${esc(b.payment.txnId)}</span>${b.payment.from ? `<br><span class="muted" style="font-size:12px">from ${esc(b.payment.from)}</span>` : ''}` : b.payBy ? `<span class="muted" style="font-size:12.5px">Due by ${esc(dayLabel(b.payBy))} ${fTime.format(b.payBy)}</span>` : '<span class="muted">—</span>'}</td>
      <td><div class="row-wrap" style="gap:6px">${actions}</div></td></tr>`;
  }
  const STATUS_TAG = { published: ['tag-green', 'Live'], pending: ['tag-warn', 'In review'], rejected: ['tag-red', 'Changes requested'], approved: ['tag-green', 'Approved'], open: ['tag-warn', 'Open'], resolved: ['tag-green', 'Resolved'], dismissed: ['tag', 'Dismissed'], confirmed: ['tag-green', 'Confirmed'], cancelled: ['tag-red', 'Cancelled'], declined: ['tag-red', 'Released'], expired: ['tag', 'Expired unpaid'] };
  const statusTag = (s) => { const [c, l] = STATUS_TAG[s] || ['tag', s]; return `<span class="tag ${c}">${esc(l)}</span>`; };
  function previewCard(d) {
    const cat = d.cat || 'art', price = +d.price || 0;
    const ts = d.date ? Date.parse(d.date + 'T12:00:00+05:00') : null;
    return `<article class="ecard box" style="padding:14px"><div class="art">${aura(cat, 'preview' + cat, (d.title || 'your event').split(/\s+/)[0].toLowerCase())}</div><div class="over" style="top:24px;left:24px;right:24px"><span class="tag tag-glass">${esc(CAT[cat] ? CAT[cat].short : '')}</span>${+d.age ? `<span class="tag tag-glass">${d.age}+</span>` : ''}</div>
      <div class="row1"><h3>${esc(d.title || 'Your event title')}</h3></div><p class="meta">${esc(d.area || 'Area')} · ${ts ? fDay.format(ts) : 'Pick a date'} · ${esc(d.time || '19:00')}</p><div class="foot">${price ? `<span class="price num">${pkr(price)}</span>` : '<span class="price free">Free</span>'}<span class="vbadge pending">${ic('shieldQ')}In review</span></div></article>`;
  }

  /* ================= Views: admin ================= */
  function viewAdmin() {
    if (!S.me) return gate('Trust team sign-in', 'This console is for the fomo admin. Locally: admin@fomo.pk.', '/admin');
    if (S.adminErr) return `<div class="wrap page-top auth" style="text-align:center"><h1 class="display h-md">Staff <em>only.</em></h1><p class="lede" style="margin:14px auto 22px">${esc(S.adminErr.message)} The server refused the request, so nothing here is visible to ordinary accounts.</p><a class="btn btn-ghost" href="/">Back to fomo</a></div>`;
    const q = S.adminQ;
    const btns = (kind, id, opts) => `<div class="row-wrap" style="flex-wrap:nowrap;gap:6px">${opts.map(([d, l, cls]) => `<button class="btn btn-sm ${cls}" data-act="adm" data-kind="${kind}" data-id="${esc(id)}" data-d="${d}">${l}</button>`).join('')}</div>`;
    const approveReject = (kind, item, pendingStatus) => item.status === pendingStatus ? btns(kind, item.id, [['approved', 'Approve', 'btn-primary'], ['rejected', 'Reject', 'btn-ghost']]) : `${statusTag(item.status)} <button class="link" style="font-size:12.5px;margin-left:8px" data-act="adm" data-kind="${kind}" data-id="${esc(item.id)}" data-d="pending">Reopen</button>`;
    const ago = (ts) => { const m = Math.round((Date.now() - ts) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
    return `<div class="wrap page-top"><p class="eyebrow" style="margin-bottom:10px">Admin console · the one staff account</p><h1 class="display h-xl">Review <em>queue.</em></h1>
      <div style="margin:22px 0 28px">${alertBox('info', 'lock', 'Every approve, reject and resolve is checked on the server (staff role only) and written to the audit log. Identity documents are never shown in lists.')}</div>
      <h2 class="h-sm" style="margin-bottom:12px">Event listings</h2>${q.events.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Event</th><th>Organizer</th><th>When</th><th>Permit</th><th>Decision</th></tr></thead><tbody>${q.events.map((e) => `<tr><td><b>${e.status === 'published' ? `<a href="/events/${e.id}">${esc(e.title)}</a>` : esc(e.title)}</b><br><span class="muted" style="font-size:12.5px">${esc(CAT[e.cat] ? CAT[e.cat].short : e.cat)} · ${e.free ? 'Free' : pkr(e.minPrice)} · cap ${e.cap}${e.age ? ` · ${e.age}+` : ''}</span></td><td>${esc(e.ownerName)}</td><td class="num">${fDay.format(e.ts)}</td><td>${e.hasPermit ? '<span class="tag tag-violet">On file</span>' : '<span class="muted">None</span>'}</td><td>${approveReject('event', e, 'pending')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No organizer listings yet. Create one from the organizer portal to see it here.</p>'}
      <h2 class="h-sm" style="margin:32px 0 12px">New crews</h2>${q.crews.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Crew</th><th>Founder</th><th>Category</th><th>Decision</th></tr></thead><tbody>${q.crews.map((c) => `<tr><td><b>${esc(c.name)}</b><br><span class="muted" style="font-size:12.5px">${esc(c.desc.slice(0, 80))}${c.desc.length > 80 ? '…' : ''}</span></td><td>${esc(c.ownerName || '')}</td><td>${esc(CAT[c.cat] ? CAT[c.cat].short : c.cat)}</td><td>${approveReject('crew', c, 'pending')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No new crews waiting.</p>'}
      <h2 class="h-sm" style="margin:32px 0 12px">Identity verification</h2><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Subject</th><th>Type</th><th>Evidence</th><th>Submitted</th><th>Decision</th></tr></thead><tbody>${q.verifications.map((v) => `<tr><td><b>${esc(v.subject)}</b></td><td>${esc(v.type)}</td><td class="muted">${ic('lock').replace('<svg', '<svg style="width:13px;height:13px;vertical-align:-2px;margin-right:4px"')}${esc(v.evidence)}</td><td class="muted">${ago(v.createdAt)}</td><td>${approveReject('verification', v, 'pending')}</td></tr>`).join('')}</tbody></table></div>
      <div class="split2" style="margin-top:32px;align-items:start"><div class="box"><b>Reports</b><div class="stack" style="margin-top:14px;gap:10px">${q.reports.length ? q.reports.map((r) => `<div class="alert ${r.status === 'open' ? 'warn' : 'info'}">${ic('flag')}<span style="flex:1"><b>${esc(r.targetType)}: ${esc(r.targetId)}</b><br>${esc(r.reason)}<br><span class="muted" style="font-size:12px">${ago(r.createdAt)}</span><div style="margin-top:8px">${r.status === 'open' ? btns('report', r.id, [['resolved', 'Resolve', 'btn-ink'], ['dismissed', 'Dismiss', 'btn-ghost']]) : statusTag(r.status)}</div></span></div>`).join('') : '<span class="muted">No reports.</span>'}</div></div>
      <div class="box"><b>Audit log</b><div class="stack" style="margin-top:14px;gap:8px;font-size:13.5px">${q.audit.length ? q.audit.slice(0, 12).map((a) => `<div class="row-wrap" style="justify-content:space-between;flex-wrap:nowrap"><span>${esc(a.actor)}: ${esc(a.action)} · ${esc(a.target)}</span><span class="mono muted">${ago(a.ts)}</span></div>`).join('') : '<span class="muted">No decisions yet.</span>'}</div>
      ${q.venueRequests.length ? `<b style="display:block;margin-top:22px">Venue requests</b><div class="stack" style="margin-top:10px;gap:6px;font-size:13.5px">${q.venueRequests.map((r) => `<span>${esc(r.name)} · ${esc(r.sport)} · ${esc(r.area)}</span>`).join('')}</div>` : ''}${q.venueMessages.length ? `<b style="display:block;margin-top:22px">Questions for venues</b><div class="stack" style="margin-top:10px;gap:8px;font-size:13.5px">${q.venueMessages.map((m) => `<span><b>${esc(m.name)}</b> to ${esc(m.venue)} <span class="muted">· ${ago(m.createdAt)}</span><br>${esc(m.text)}</span>`).join('')}</div>` : ''}</div></div><div style="height:90px"></div></div>`;
  }

  /* ================= Views: info ================= */
  function viewSafety() {
    const p = S.boot.refundPolicies;
    return `<div class="wrap page-top" style="max-width:920px"><p class="eyebrow" style="margin-bottom:10px">Safety, refunds and rules</p><h1 class="display h-xl">How fomo keeps you <em>safer.</em></h1><p class="lede" style="margin-top:16px">Meeting new people should feel easy, not risky. Here is what we check, what we don’t, and what happens when something goes wrong.</p>
      <div class="dsec" id="s-verify"><h2>Verification</h2><p>Every account verifies a mobile number with a one-time code. Hosts and venue owners also submit a CNIC or business registration and a selfie, which a person on our team reviews. Documents are encrypted and only the review team can open them.</p><p>The verified badge appears only after that review passes. Hosts who haven’t finished are labelled “Not yet verified”, so you can decide before you pay them.</p></div>
      <div class="dsec" id="s-pay"><h2>Payments</h2><p>fomo is a place to find and list plans. It doesn’t take, hold or pass on money, and it charges no fees. When you reserve a paid spot, you see the host’s own JazzCash, Easypaisa, Raast or bank details, pay them directly with your booking reference in the message, and add the transaction ID in fomo. The host confirms they received it and your spot is confirmed.</p><ul class="ticks"><li>${ic('lock')}<span>Payment details are shown only to people who have reserved a spot, never on the public listing.</span></li><li>${ic('clock')}<span>Unpaid reservations are released after 24 hours (or at the start time, if sooner) so spots don’t get stuck.</span></li><li>${ic('flag')}<span>Never pay anyone who asks you to send money outside the details shown in fomo. Report it instead.</span></li></ul></div>
      <div class="dsec" id="s-refunds"><h2>Refunds and cancellations</h2><p>Because you pay hosts directly, refunds come from the host, the same way you paid. fomo shows each host’s rule before you reserve and records what was agreed.</p><ul class="ticks"><li>${ic('refund')}<span><b>Host cancels:</b> the host refunds you in full. Report it if they don’t.</span></li><li>${ic('refund')}<span><b>Standard events:</b> ${esc(p.full48)}</span></li><li>${ic('refund')}<span><b>Flexible events:</b> ${esc(p.full24)}</span></li><li>${ic('refund')}<span><b>Venue slots:</b> ${esc(p.venue)}</span></li></ul></div>
      <div class="dsec" id="s-rules"><h2>What can be listed</h2><p>Legal public events only. These are not allowed:</p><ul class="ticks"><li>${ic('x')}Events that serve, sell or promote alcohol or drugs</li><li>${ic('x')}Gambling, betting or prize schemes that need a stake</li><li>${ic('x')}Night events at unlicensed venues, or public gatherings without a required NOC</li><li>${ic('x')}Weapons, hate speech, harassment or anything that targets a group</li><li>${ic('x')}Listings that hide the real organizer, price or location</li></ul></div>
      <div class="dsec" style="border-bottom:0" id="s-report"><h2>Reporting and blocking</h2><p>Every listing and crew has a report option, and a person reviews each report. Phone numbers and emails typed into chat are hidden automatically.</p><p>In an emergency, call 15 for police or 1122 for rescue first.</p></div><div style="height:70px"></div></div>`;
  }
  function viewHelp() {
    return `<div class="wrap page-top" style="max-width:920px"><p class="eyebrow" style="margin-bottom:10px">Help</p><h1 class="display h-xl">Questions, <em>answered.</em></h1><div class="faq" style="margin:28px 0 36px">${S.boot.faqs.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>
      <div class="box row-wrap" style="justify-content:space-between"><span><b>Still stuck?</b><br><span class="muted" style="font-size:14px">Support email: <span class="mono" style="user-select:all">help@fomo.pk</span> (example address for this build)</span></span><a class="btn btn-ghost btn-sm" href="/safety">Safety and refunds</a></div><div style="height:90px"></div></div>`;
  }
  const view404 = () => `<div class="wrap page-top" style="text-align:center;padding-bottom:110px"><p class="mono accent-text">404</p><h1 class="display h-xl" style="margin:14px auto 0;max-width:14ch">You missed <em>this one.</em></h1><p class="lede" style="margin:18px auto 30px">This page doesn’t exist, or the plan has ended. Plenty of others haven’t.</p><div class="row-wrap" style="justify-content:center"><a class="btn btn-primary" href="/discover">See what’s on</a><a class="btn btn-ghost" href="/">Home</a></div></div>`;
  const viewError = (err) => `<div class="wrap page-top auth" style="text-align:center"><h1 class="display h-md">Can’t load this <em>right now.</em></h1><p class="lede" style="margin:14px auto 22px">${esc(err.message || 'Something went wrong.')}</p><button class="btn btn-primary" data-act="retry">Try again</button></div>`;

  /* ================= Router ================= */
  let lastPath = location.pathname + location.search;
  function parse() {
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

  let renderToken = 0;
  async function render(opts = {}) {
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
    onScroll(); sxOpen = false; syncGlides();
    if (r.name === 'checkout') { tickHold(); S.cleanups.push(() => clearInterval(holdTimer)); }
    if (!reduceMotion && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((en) => en.forEach((x) => { if (x.isIntersecting) { x.target.classList.remove('pre'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px' });
      $$('.reveal').forEach((el) => { if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add('pre'); io.observe(el); } });
      S.cleanups.push(() => io.disconnect());
    }
  }
  function nav(path, opts = {}) {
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

  /* ================= Actions ================= */
  function requireSession(after) { if (S.me) return true; toast('Sign in first. It takes a minute.', 'lock'); nav(withNext('/signup', after)); return false; }
  function setErr(input, text) {
    if (!input || !input.id) return;
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    const m = $('#' + input.id + '-msg');
    if (m) { m.className = text ? 'ferr' : 'fhint'; m.textContent = text || m.getAttribute('data-hint') || ''; }
    input.setAttribute('aria-describedby', input.id + '-msg');
  }
  /** Shows field errors next to the matching inputs, or in the form's general error box. Returns true if any were shown. */
  function applyFieldErrors(form, err) {
    if (!err || !err.fields) return false;
    let first = null;
    const box = form.querySelector('[id$="-err"]');
    Object.entries(err.fields).forEach(([name, msg]) => {
      const input = form.elements.namedItem(name);
      const el = input && typeof input.length === 'number' && !input.tagName ? input[0] : input;
      const msgEl = el && el.id ? document.getElementById(el.id + '-msg') : null;
      if (msgEl) setErr(el, msg);
      else if (box) box.insertAdjacentHTML('beforeend', `<div class="ferr">${ic('alert')}${esc(msg)}</div>`);
      if (el && !first) first = el;
    });
    if (first && first.focus) first.focus();
    return true;
  }
  function clearFormErrors(form) { $$('[aria-invalid="true"]', form).forEach((i) => setErr(i, '')); $$('[id$="-err"]', form).forEach((b) => { b.innerHTML = ''; }); }
  const F = (form, n) => form.elements.namedItem(n);
  async function busy(btn, fn, label = 'Working…') {
    if (!btn) return fn();
    if (reduceMotion) {
      const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${label}`;
      try { return await fn(); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
    }
    // Button to progress: the button pinches into a bar, fills while the request runs, then turns back into the button.
    const bar = document.createElement('span'); bar.className = 'bprog'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
    const sr = document.createElement('span'); sr.className = 'sr'; sr.setAttribute('role', 'status'); sr.textContent = label;
    btn.append(bar, sr); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.classList.add('morph');
    const t0 = performance.now();
    await nextFrame(); btn.classList.add('as-bar');
    try { return await fn(); } finally {
      if (btn.isConnected) {
        const left = 420 - (performance.now() - t0); if (left > 0) await wait(left);
        btn.classList.add('bar-done'); await wait(200);
        btn.classList.remove('as-bar'); await wait(320);
        bar.remove(); sr.remove(); btn.classList.remove('morph', 'bar-done'); btn.disabled = false; btn.removeAttribute('aria-busy');
      }
    }
  }
  async function refreshBoot() { await loadBoot(); }

  const ACT = {
    'loc-ask': (el) => { closeMenu(); closeLayer(); askLocation(el); },
    'loc-pick': () => { closeMenu(); openAreaPicker(); },
    'loc-area': (el) => {
      const ll = S.boot.areaPoints[el.dataset.city][el.dataset.area];
      setLoc({ lat: ll[0], lng: ll[1], label: `near ${el.dataset.area}`, ts: Date.now(), picked: true });
      closeLayer(); toast(`Showing plans near ${el.dataset.area} first`, 'pin'); render({ scroll: false });
    },
    'loc-off': () => { closeMenu(); setLoc(null); localSet('loc', null); toast('Near me is off', 'pin'); render({ scroll: false }); },
    'loc-menu': (el) => toggleMenu(el, `<p class="eyebrow" style="padding:8px 12px 4px">Sorting by distance from <b>${esc(locLabel())}</b></p><button role="menuitem" data-act="loc-ask">Update to my current location</button><button role="menuitem" data-act="loc-pick">Choose an area instead</button><a role="menuitem" href="/discover?sort=near">See all plans by distance</a><hr><button role="menuitem" data-act="loc-off">Turn off near me</button>`),
    'loc-menu-inline': () => openAreaPicker(),
    copy: async (el) => {
      try { await navigator.clipboard.writeText(el.dataset.text); const old = el.textContent; el.textContent = 'Copied'; setTimeout(() => { if (el.isConnected) el.textContent = old; }, 1400); } catch (e) { toast('Couldn’t copy. Select it and copy by hand.', 'alert'); }
    },
    'pay-toggle': (el) => { S.payOpen = S.payOpen === el.dataset.ref ? null : el.dataset.ref; render({ scroll: false }); },
    'host-decide': async (el) => {
      const a = el.dataset.a;
      if (a === 'release' && !el.dataset.sure) { el.dataset.sure = '1'; el.textContent = 'Tap again to release'; el.classList.add('btn-danger'); return; }
      await busy(el, async () => {
        try {
          await API.post(`/api/host/bookings/${encodeURIComponent(el.dataset.ref)}/decision`, { action: a });
          toast(a === 'confirm' ? 'Payment confirmed. The guest can see it.' : a === 'not_received' ? 'The guest was asked to check their payment.' : 'Spot released', 'check');
          S.av = {}; await refreshBoot().catch(() => {}); render({ scroll: false });
        } catch (err) { toastErr(err); }
      }, '…');
    },
    'hc-pin': (el) => {
      if (!('geolocation' in navigator)) { toast('This browser can’t share a location.', 'alert'); return; }
      const f = el.closest('form'); el.disabled = true;
      navigator.geolocation.getCurrentPosition((pos) => {
        const lat = +pos.coords.latitude.toFixed(5), lng = +pos.coords.longitude.toFixed(5);
        F(f, 'lat').value = lat; F(f, 'lng').value = lng; el.disabled = false;
        const area = nearestArea({ lat, lng });
        $('#hc-pin-msg').innerHTML = `Pinned${area ? ` near <b>${esc(area)}</b>` : ''} (${lat}, ${lng}). <button type="button" class="link" data-act="hc-unpin">Remove pin</button>`;
        if (area && !F(f, 'area').value) { F(f, 'area').value = area; updatePreview(); }
      }, () => { el.disabled = false; toast('Couldn’t get your location. The area you type is used instead.', 'pin'); }, { timeout: 12000 });
    },
    'hc-unpin': (el) => { const f = el.closest('form'); F(f, 'lat').value = ''; F(f, 'lng').value = ''; $('#hc-pin-msg').textContent = 'Optional. Without a pin, “near me” uses the area you typed.'; },
    'search-open': (el) => { if (el && el.closest('.sx') && window.innerWidth >= 760) expandSearch(); else openSearch(); },
    'search-collapse': () => collapseSearch(true),
    'layer-close': () => closeLayer(),
    'ov-term': (el) => { const i = (el.closest('.sx') && $('#sxq')) || $('#ovq'); i.value = el.dataset.term; i.dispatchEvent(new Event('input')); i.focus(); },
    retry: () => render(),
    reload: () => location.reload(),
    'city-menu': (el) => toggleMenu(el, S.boot.cities.map((c) => `<button role="menuitem" data-act="set-city" data-city="${c.id}"${c.live ? '' : ' disabled'}><span class="${S.city === c.id ? 'sel' : ''}">${esc(c.name)}</span><span class="muted" style="font-size:12px">${c.live ? (S.city === c.id ? 'Selected' : '') : 'Coming soon'}</span></button>`).join('')),
    'set-city': (el) => { S.city = el.dataset.city; localSet('city', S.city); S.vf.city = S.city; closeMenu(); toast(`Showing ${cityName(S.city)} first`, 'pin'); renderFooter(); render({ scroll: false }); },
    'profile-menu': (el) => toggleMenu(el, `<a role="menuitem" href="/account">Profile</a><a role="menuitem" href="/account/bookings">My plans</a><a role="menuitem" href="/account/saved">Saved</a><a role="menuitem" href="/account/crews">My crews</a><hr><a role="menuitem" href="/host">Your hosting</a><a role="menuitem" href="/host/guests">Guests and payments</a><a role="menuitem" href="/host/create">List an event</a>${S.me && S.me.role === 'admin' ? '<hr><a role="menuitem" href="/admin">Admin console</a>' : ''}<a role="menuitem" href="/account/settings">Settings</a><button role="menuitem" data-act="logout">Sign out</button>`),
    'menu-open': () => {
      openLayer(`<div class="sheet-panel"><div class="row-wrap" style="justify-content:space-between;margin-bottom:16px">${wordmark()}<button class="icon-btn" data-act="layer-close" aria-label="Close menu">${ic('x')}</button></div>
        ${[['/discover', 'Explore'], ['/events', 'Events'], ['/crews', 'Crews'], ['/venues', 'Venues'], ['/account/bookings', 'My plans']].map(([h, l]) => `<a class="big" href="${h}">${l}</a>`).join('')}
        <div class="stack" style="margin-top:22px;gap:10px"><a class="btn btn-primary" href="/host/create">${ic('plus')}List your event</a><button class="btn btn-ghost" data-act="${S.loc ? 'loc-pick' : 'loc-ask'}">${ic('pin')}${S.loc ? 'Near ' + esc(locLabel()) + ' · change' : 'Show plans near me'}</button>${S.me ? '<a class="btn btn-ghost" href="/account">Your account</a><a class="btn btn-ghost" href="/host">Your hosting</a>' : '<a class="btn btn-ink" href="/signup">Sign up</a><a class="btn btn-ghost" href="/login">Log in</a>'}
        <p class="eyebrow" style="margin-top:14px">City</p><div class="row-wrap">${S.boot.cities.map((c) => `<button class="chip" ${c.live ? `data-act="set-city" data-city="${c.id}" aria-pressed="${S.city === c.id}"` : 'disabled style="opacity:.5"'}>${esc(c.name)}${c.live ? '' : ' · soon'}</button>`).join('')}</div></div></div>`, 'sheet');
      const first = $('#layer .sheet-panel button'); if (first) first.focus();
    },
    save: async (el, e) => {
      e.preventDefault(); e.stopPropagation();
      const id = el.dataset.id;
      if (!requireSession(location.pathname)) return;
      const on = !isSaved(id);
      try {
        const d = on ? await API.put(`/api/me/saved/${id}`) : await API.del(`/api/me/saved/${id}`);
        S.me.saved = d.saved;
        $$(`.save[data-id="${id}"]`).forEach((b) => { b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Remove from saved' : 'Save for later'); });
        toast(on ? 'Saved to your account' : 'Removed from saved', 'heart');
      } catch (err) { toastErr(err); }
    },
    'home-cat': (el) => { S.homeCat = el.dataset.cat; $$('[data-act="home-cat"]').forEach((b) => b.setAttribute('aria-pressed', b === el)); $('#homeGrid').innerHTML = homeGridHTML(S.boot.events.filter((e) => S.homeCat === 'all' || e.cat === S.homeCat).slice(0, 8)); },
    'f-cat': (el) => { S.f.cat = el.dataset.cat; S.f.limit = FDEF.limit; $$('[data-act="f-cat"]').forEach((b) => b.setAttribute('aria-pressed', b === el)); refreshResults(); },
    'f-view': (el) => { S.f.view = el.dataset.v; refreshResults(); },
    'f-more': () => { S.f.limit += 12; refreshResults(); },
    'f-clear': (el) => { const k = el.dataset.key; S.f[k] = FDEF[k]; syncDiscoverUrl(); rerenderDiscover(); },
    'f-reset': () => { S.f = { ...FDEF }; syncDiscoverUrl(); rerenderDiscover(); },
    'ev-cat': (el) => { S.evCat = el.dataset.cat; render({ scroll: false }); },
    'vf-date': async (el) => { S.vf.off = +el.dataset.off; await ensureAv(S.vf.off).catch(toastErr); render({ scroll: false }); },
    'vf-reset': () => { S.vf = { ...VFDEF }; render({ scroll: false }); },
    'bw-date': async (el) => {
      const sc = el.closest('.bw').dataset.scope, st = S.bw[sc];
      st.off = +el.dataset.off; st.hour = null; st.loading = true; renderBW(sc);
      try { await ensureAv(st.off, true); } catch (err) { toastErr(err); }
      st.loading = false; renderBW(sc);
    },
    'bw-court': (el) => { const sc = el.closest('.bw').dataset.scope; S.bw[sc].court = +el.dataset.ci; S.bw[sc].hour = null; renderBW(sc); },
    'bw-slot': (el) => {
      const sc = el.closest('.bw').dataset.scope;
      if (el.getAttribute('aria-disabled') === 'true') { toast('That slot isn’t available. Pick an open one.', 'alert'); return; }
      const h = +el.dataset.h; S.bw[sc].hour = S.bw[sc].hour === h ? null : h; renderBW(sc);
      const b = $(`#bw-${sc} .slot[data-h="${h}"]`); if (b) b.focus();
    },
    'bw-continue': async (el) => {
      const sc = el.closest('.bw').dataset.scope, st = S.bw[sc], v = VEN[st.venueId];
      if (st.hour == null) return;
      if (!requireSession('/venues/' + v.id)) return;
      await busy(el, async () => {
        try {
          const { hold } = await API.post('/api/holds', { venueId: v.id, court: st.court, date: ymd(dayStart(st.off)), hour: st.hour });
          S.hold = hold;
          S.checkout = { key: 'co_' + uid(), type: 'venue', itemId: v.id, holdId: hold.id, title: `${v.name} · ${hold.courtName}`, place: v.address, whenTs: hold.whenTs, line: `${hourLabel(hold.hour)} to ${hourLabel(hold.hour + 1)}`, qty: 1, subtotal: hold.price, total: hold.total, refund: 'venue', age: 0, step: 1 };
          st.hour = null;
          nav('/checkout');
        } catch (err) {
          toastErr(err);
          if (err.code === 'slot_unavailable') { st.hour = null; await ensureAv(st.off, true).catch(() => {}); renderBW(sc); }
        }
      }, 'Holding your slot…');
    },
    tier: (el) => { const id = el.dataset.ev; S.tierPick = { ev: id, tier: el.value, qty: S.tierPick && S.tierPick.ev === id ? S.tierPick.qty : 1 }; render({ scroll: false }); const r = $('.panel input[name="tier"]:checked'); if (r) r.focus({ preventScroll: true }); },
    qty: (el) => {
      const id = el.dataset.ev, e = EV[id];
      const cur = S.tierPick && S.tierPick.ev === id ? S.tierPick : { ev: id, tier: e.tiers[0].id, qty: 1 };
      cur.qty = Math.max(1, Math.min(Math.min(6, e.left), cur.qty + +el.dataset.d)); S.tierPick = cur;
      const d = el.dataset.d; render({ scroll: false });
      const q = $(`.panel .qty button[data-d="${d}"]`); if (q && !q.disabled) q.focus({ preventScroll: true });
    },
    'get-tickets': (el) => {
      const e = EV[el.dataset.ev];
      if (!requireSession('/events/' + e.id)) return;
      const p = S.tierPick && S.tierPick.ev === e.id ? S.tierPick : { tier: e.tiers[0].id, qty: 1 };
      const t = e.tiers.find((x) => x.id === p.tier) || e.tiers[0];
      if (e.left < p.qty) { toast('Not enough spots left for that many.', 'alert'); return; }
      const sub = t.price * p.qty;
      S.checkout = { key: 'co_' + uid(), type: 'event', itemId: e.id, tierId: t.id, qty: p.qty, title: e.title, place: `${e.place}, ${e.area}`, whenTs: e.ts, line: `${t.name} × ${p.qty}`, subtotal: sub, total: sub, refund: e.refund, age: e.age, step: 1 };
      nav('/checkout');
    },
    share: async (el) => {
      const e = EV[el.dataset.ev];
      const text = `${e.title}, ${fLong.format(e.ts)} at ${fTime.format(e.ts)}, ${e.place}. ${location.origin}/events/${e.id}`;
      try {
        if (navigator.share) { await navigator.share({ title: e.title, text, url: `${location.origin}/events/${e.id}` }); return; }
        await navigator.clipboard.writeText(text); toast('Link copied. Paste it in your group chat.', 'share');
      } catch (err) { if (err && err.name !== 'AbortError') toast('Couldn’t copy. Copy the address bar instead.', 'alert'); }
    },
    'report-open': (el) => {
      if (!requireSession(location.pathname)) return;
      const box = $('#reportBox');
      box.innerHTML = `<form class="box stack" style="margin-top:14px" data-form="report" data-type="${el.dataset.type}" data-id="${esc(el.dataset.id)}" novalidate>${field('rp-reason', 'What’s wrong?', '<textarea id="rp-reason" class="field" name="reason" maxlength="500" placeholder="Wrong age limit, misleading price, unsafe behaviour…"></textarea>')}<div class="row-wrap"><button class="btn btn-ink btn-sm" type="submit">Send report</button></div></form>`;
      $('#rp-reason').focus();
    },
    join: async (el) => {
      const id = el.dataset.crew;
      if (!requireSession('/crews/' + id)) return;
      try {
        const d = await API.post(`/api/crews/${encodeURIComponent(id)}/join`);
        Object.assign(crewById(id), d.crew);
        if (d.requested) {
          if (!S.me.requested.includes(id)) S.me.requested.push(id);
          toast('Request sent. You’re in once the founder approves.', 'users'); render({ scroll: false }); return;
        }
        if (!S.me.joined.includes(id)) S.me.joined.push(id);
        toast('You’re in. Meet your new weekend crew.', 'users');
        if (S.route.name === 'crew') { S.chat[id] = (await API.get(`/api/crews/${encodeURIComponent(id)}/messages`)).messages; }
        render({ scroll: false });
      } catch (err) { toastErr(err); }
    },
    leave: async (el) => {
      const id = el.dataset.crew;
      try {
        const d = await API.post(`/api/crews/${encodeURIComponent(id)}/leave`);
        const asked = isRequested(id);
        S.me.joined = S.me.joined.filter((x) => x !== id); S.me.requested = S.me.requested.filter((x) => x !== id); Object.assign(crewById(id), d.crew); delete S.chat[id];
        toast(asked ? 'Request withdrawn' : 'You left the crew', 'logout'); render({ scroll: false });
      } catch (err) { toastErr(err); }
    },
    'req-decide': async (el) => {
      const id = el.dataset.crew;
      await busy(el, async () => {
        try {
          const d = await API.post(`/api/crews/${encodeURIComponent(id)}/requests/${encodeURIComponent(el.dataset.id)}`, { decision: el.dataset.d });
          Object.assign(crewById(id), d.crew); toast(d.decision === 'approve' ? 'They’re in the crew now' : 'Request declined', 'users');
        } catch (err) { toastErr(err); }
        render({ scroll: false });
      }, '…');
    },
    'msg-venue': (el) => {
      if (!requireSession('/venues/' + el.dataset.v)) return;
      $('#msgBox').innerHTML = `<form class="box stack" style="margin-top:14px" data-form="venue-msg" data-venue="${el.dataset.v}" novalidate>${field('vmsg', 'Your question', '<textarea id="vmsg" class="field" name="text" maxlength="500" placeholder="Do you rent rackets for beginners?"></textarea>')}<div class="row-wrap"><button class="btn btn-primary btn-sm" type="submit">Send</button></div></form>`;
      $('#vmsg').focus();
    },
    'co-next': () => { S.checkout.step = 2; render(); },
    'co-back': () => { S.checkout.step = Math.max(1, S.checkout.step - 1); S.checkout.error = null; render(); },
    'co-cancel': async () => {
      const co = S.checkout; if (!co) return;
      const to = co.type === 'venue' ? '/venues/' + co.itemId : '/events/' + co.itemId;
      if (co.holdId) { await API.del('/api/holds/' + co.holdId).catch(() => {}); S.av = {}; }
      S.checkout = null; S.hold = null; toast('Checkout cancelled. Nothing was charged.', 'x'); nav(to);
    },
    'otp-back': () => { S.otp = null; render(); },
    logout: async () => { closeMenu(); try { await API.post('/api/auth/logout'); } catch (e) { /* signed out anyway */ } S.me = null; S.bookings = null; S.chat = {}; await refreshBoot().catch(() => {}); toast('Signed out', 'logout'); nav('/'); },
    go: (el) => nav(el.dataset.to),
    'ev-ask': (el) => {
      const e = S.hostEvents.find((x) => x.id === el.dataset.id), row = $('#ev-' + CSS.escape(e.id));
      row.innerHTML = `<div class="stack confirm-box"><span>${e.taken && e.ts > Date.now() ? `<b>${plural(e.taken, 'spot')} booked.</b> Those bookings are cancelled, and you return any money you received.` : 'Takes the listing down for good.'}</span><div class="row-wrap"><button class="btn btn-sm btn-danger hold" data-act="ev-yes" data-id="${esc(e.id)}" data-hold="1000" aria-label="Press and hold to remove ${esc(e.title)}">Hold to remove</button><button class="btn btn-ghost btn-sm" data-act="cx-no">Keep it</button></div></div>`;
      $('button', row).focus();
    },
    'ev-yes': async (el) => {
      await busy(el, async () => {
        try {
          const d = await API.del('/api/host/events/' + encodeURIComponent(el.dataset.id));
          await refreshBoot(); toast(d.cancelled ? `Listing removed, ${plural(d.cancelled, 'booking')} cancelled` : 'Listing removed', 'trash'); render({ scroll: false });
        } catch (err) { toastErr(err); }
      }, 'Removing…');
    },
    'del-ask': () => { $('#delZone').innerHTML = alertBox('err', 'alert', `This permanently deletes your fomo account. It can’t be undone. <span id="holdHint">Press and hold the button to confirm. Let go early and nothing happens.</span><div class="row-wrap" style="margin-top:12px"><button class="btn btn-sm btn-danger hold" data-act="del-yes" data-hold="1400" aria-describedby="holdHint">Hold to delete</button><button class="btn btn-ghost btn-sm" data-act="del-no">Keep it</button></div>`); },
    'del-no': () => render({ scroll: false }),
    'del-yes': async (el) => { await busy(el, async () => { try { await API.del('/api/me'); S.me = null; S.bookings = null; await refreshBoot(); toast('Your account was deleted', 'trash'); nav('/'); } catch (err) { toastErr(err); } }, 'Deleting…'); },
    'rv-ask': (el) => {
      const ref = el.dataset.ref, id = `rvt-${ref}`;
      $('#rv-' + CSS.escape(ref)).innerHTML = `<form class="stack" style="margin-top:14px;gap:12px;border-top:1px dashed var(--line-2);padding-top:16px" data-form="review" data-ref="${esc(ref)}" novalidate>${field(`rvr-${ref}`, 'Your rating', `<select id="rvr-${esc(ref)}" class="field" name="rating" style="width:auto">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${'★'.repeat(n)} ${n} out of 5</option>`).join('')}</select>`)}${field(id, 'How was it?', `<textarea id="${esc(id)}" class="field" name="text" maxlength="400" placeholder="What was good, and what should others know?"></textarea>`, '', 'Shown with your first name.')}<div><button class="btn btn-primary btn-sm" type="submit">Post review</button></div></form>`;
      $('#' + CSS.escape(id)).focus();
    },
    'cx-ask': (el) => {
      const ref = el.dataset.ref, b = (S.bookings || []).find((x) => x.ref === ref);
      const r = b.refundPreview || { text: 'Refund under the listing’s rule' };
      $('#cx-' + CSS.escape(ref)).innerHTML = `<div class="stack" style="gap:8px;max-width:250px"><span style="font-size:13px">${esc(r.text)}.</span><div class="row-wrap" style="gap:6px"><button class="btn btn-sm btn-danger hold" data-act="cx-yes" data-ref="${esc(ref)}" data-hold="1000" aria-label="Press and hold to cancel this booking">Hold to cancel</button><button class="btn btn-ghost btn-sm" data-act="cx-no">Keep it</button></div></div>`;
    },
    'cx-no': () => render({ scroll: false }),
    'cx-yes': async (el) => {
      await busy(el, async () => {
        try { await API.post(`/api/bookings/${encodeURIComponent(el.dataset.ref)}/cancel`); S.av = {}; await refreshBoot(); toast('Booking cancelled', 'x'); render({ scroll: false }); } catch (err) { toastErr(err); }
      }, 'Cancelling…');
    },
    adm: async (el) => {
      await busy(el, async () => {
        try {
          await API.post('/api/admin/decisions', { kind: el.dataset.kind, id: el.dataset.id, decision: el.dataset.d });
          if (el.dataset.kind === 'event' || el.dataset.kind === 'crew') await refreshBoot();
          toast('Decision saved and logged', 'check'); render({ scroll: false });
        } catch (err) { toastErr(err); }
      }, '…');
    }
  };
  function rerenderDiscover() { if (S.route.name !== 'discover') nav(location.pathname + location.search, { replace: true }); else render({ scroll: false }); }

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.classList && (t.classList.contains('sheet') || t.classList.contains('overlay'))) { closeLayer(); return; }
    if (openMenu && !openMenu.menu.contains(t) && !openMenu.btn.contains(t)) closeMenu();
    if (sxOpen && !t.closest('.sx')) collapseSearch(false);
    const a = t.closest('[data-act]');
    if (a && a.hasAttribute('data-hold')) return; // fired by holdComplete, never by a plain click
    if (a && !(a.tagName === 'INPUT')) { const fn = ACT[a.dataset.act]; if (fn) { fn(a, e); return; } }
    // Client-side navigation for same-origin links
    const link = t.closest('a[href]');
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = link.getAttribute('href');
    if (!href || !href.startsWith('/') || href.startsWith('//') || link.target || link.hasAttribute('download')) return;
    if (href.startsWith('/api/')) return;
    e.preventDefault();
    if ($('#layer').innerHTML) closeLayer();
    if (href === location.pathname + location.search && !location.hash) { render({ scroll: true }); return; }
    nav(href);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const b = closeMenu(); if (b) b.focus(); closeLayer(); if (sxOpen) collapseSearch(true); }
    if (openMenu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = $$('button:not([disabled]), a', openMenu.menu); const i = items.indexOf(document.activeElement);
      e.preventDefault(); const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; if (n) n.focus();
    }
    if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); ACT['search-open']($('#sx .sx-btn')); }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.matches('[data-act="tier"]')) return ACT.tier(t);
    if (t.matches('[data-act="pref"]')) {
      try { const d = await API.patch('/api/me/prefs', { [t.dataset.k]: t.checked }); S.me.prefs = d.prefs; toast('Saved', 'check'); } catch (err) { t.checked = !t.checked; toastErr(err); }
      return;
    }
    if (t.matches('[data-act-change="cal-venue"]')) { S.calVenue = t.value; render({ scroll: false }); return; }
    if (t.matches('[data-act-change="pm-method"]')) {
      const f = t.closest('form'), m = t.value;
      $$('.pm-acct', f).forEach((x) => x.classList.toggle('is-hidden', m === 'Cash on arrival'));
      $$('.pm-bank', f).forEach((x) => x.classList.toggle('is-hidden', m !== 'Bank transfer'));
      const num = F(f, 'payoutNumber'); if (num) { num.placeholder = m === 'Bank transfer' ? 'PK36 XXXX 0000 0000 0000 0000' : '0312 3456789'; const lab = f.querySelector(`label[for="${num.id}"]`); if (lab) lab.textContent = m === 'Bank transfer' ? 'Account number or IBAN' : 'Wallet / Raast number'; }
      return;
    }
    if (t.matches('[data-act-change="hc-city"]')) { const dl = $('#hc-areas'); if (dl) dl.innerHTML = ((S.boot.areas || {})[t.value] || []).map((a) => `<option value="${esc(a)}">`).join(''); updatePreview(); return; }
    if (t.matches('[data-filter]') && t.tagName === 'SELECT') {
      const k = t.dataset.filter; S.f[k] = t.value; S.f.limit = FDEF.limit;
      if (k === 'city') { S.f.area = 'all'; syncDiscoverUrl(); rerenderDiscover(); return; }
      if ((k === 'dist' && t.value !== 'any' && !S.loc) || (k === 'sort' && t.value === 'near' && !S.loc)) { askLocation(); }
      refreshResults(); return;
    }
    if (t.matches('[data-vfilter]')) { S.vf[t.dataset.vfilter] = t.type === 'range' && +t.value >= +t.max ? 'any' : t.value; render({ scroll: false }); return; }
    if (t.matches('[data-cf]') && t.tagName === 'SELECT') { S[t.dataset.cf] = t.value; refreshCrews(); return; }
    if (t.matches('[data-bw="venue"]')) {
      const sc = t.closest('.bw').dataset.scope; S.bw[sc] = { venueId: t.value, off: S.bw[sc].off, court: 0, hour: null, loading: false }; renderBW(sc);
      const s2 = $('#bwv-' + sc); if (s2) s2.focus(); return;
    }
    if (t.closest('[data-form="host-create"]')) updatePreview();
  });
  let qTimer = null;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-filter="q"]')) { clearTimeout(qTimer); qTimer = setTimeout(() => { S.f.q = t.value; S.f.limit = FDEF.limit; refreshResults(); }, 160); }
    if (t.matches('[data-cf="cq"]')) { clearTimeout(qTimer); qTimer = setTimeout(() => { S.cq = t.value; refreshCrews(); }, 160); }
    if (t.closest('[data-form="host-create"]')) updatePreview();
    if (t.getAttribute('aria-invalid') === 'true') setErr(t, '');
  });
  function refreshCrews() { const el = $('#crewResults'); if (el) el.innerHTML = crewResults(crewList()); }
  function updatePreview() {
    const f = $('[data-form="host-create"]'); if (!f) return;
    const fs = $('#hc-payfs'); if (fs) fs.classList.toggle('is-hidden', !(+F(f, 'price').value > 0));
    $('#hcPreview').innerHTML = previewCard({ title: F(f, 'title').value, cat: F(f, 'cat').value, area: F(f, 'area').value, date: F(f, 'date').value, time: F(f, 'time').value, price: F(f, 'price').value, age: F(f, 'age').value });
  }
  const readFile = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = () => reject(new Error('Could not read the file.')); r.readAsDataURL(file); });

  /* ---------- Forms ---------- */
  document.addEventListener('submit', async (e) => {
    const f = e.target, kind = f.dataset.form; if (!kind) return;
    e.preventDefault();
    const btn = f.querySelector('button[type="submit"]');
    if (kind === 'filters' || kind === 'vfilters' || kind === 'cfilters') return;
    if (kind === 'hero-search') { const p = new URLSearchParams(); ['q', 'city', 'when', 'price'].forEach((k) => { const v = F(f, k).value.trim(); if (v && v !== FDEF[k]) p.set(k, v); }); nav('/discover' + (p.toString() ? '?' + p : '')); return; }
    if (kind === 'search-inline') { const q = $('#sxq').value.trim(); collapseSearch(false); nav('/discover' + (q ? '?q=' + encodeURIComponent(q) : '')); return; }
    if (kind === 'search-overlay') { const q = $('#ovq').value.trim(); closeLayer(); nav('/discover' + (q ? '?q=' + encodeURIComponent(q) : '')); return; }
    clearFormErrors(f);
    try {
      if (kind === 'newsletter') {
        const d = await busy(btn, () => API.post('/api/newsletter', { email: F(f, 'email').value }), '…');
        $('#newsMsg').className = 'fhint'; $('#newsMsg').textContent = d.message; return;
      }
      if (kind === 'signup') {
        const body = { name: F(f, 'name').value, email: F(f, 'email').value, phone: F(f, 'phone').value, password: F(f, 'password').value, city: F(f, 'city').value, interests: $$('input[name="interests"]:checked', f).map((i) => i.value), age16: F(f, 'age16').checked, terms: F(f, 'terms').checked };
        S.signDraft = { name: body.name, email: body.email, phone: body.phone, interests: body.interests };
        const d = await busy(btn, () => API.post('/api/auth/signup', body), 'Sending code…');
        S.otp = d; render(); setTimeout(() => { const o = $('#otp'); if (o) o.focus(); }, 30); return;
      }
      if (kind === 'otp') {
        const d = await busy(btn, () => API.post('/api/auth/verify', { challengeId: S.otp.challengeId, code: F(f, 'code').value }), 'Verifying…');
        S.otp = null; S.signDraft = null; await refreshBoot(); S.me = d.me;
        toast(`Welcome to fomo, ${S.me.name.split(' ')[0]}`, 'check');
        nav(nextPath() || '/account'); return;
      }
      if (kind === 'login') {
        const d = await busy(btn, () => API.post('/api/auth/login', { email: F(f, 'email').value, password: F(f, 'password').value }), 'Logging in…');
        await refreshBoot(); S.me = d.me;
        toast(`Welcome back, ${S.me.name.split(' ')[0]}`, 'check');
        nav(nextPath() || '/account'); return;
      }
      if (kind === 'forgot') {
        const d = await busy(btn, () => API.post('/api/auth/forgot', { email: F(f, 'email').value }), 'Sending…');
        $('#fg-done').innerHTML = alertBox('info', 'info', esc(d.message)); return;
      }
      if (kind === 'reset') {
        const d = await busy(btn, () => API.post('/api/auth/reset', { token: location.hash.slice(1), password: F(f, 'password').value }), 'Saving…');
        await refreshBoot().catch(() => {}); toast(d.message, 'check'); nav('/login', { replace: true }); return;
      }
      if (kind === 'crew-new') {
        const body = { name: F(f, 'name').value, desc: F(f, 'desc').value, cat: F(f, 'cat').value, city: F(f, 'city').value, visibility: F(f, 'visibility').value, first: F(f, 'first').value, rules: F(f, 'rules').value.split('\n'), policy: F(f, 'policy').checked };
        const d = await busy(btn, () => API.post('/api/crews', body), 'Submitting…');
        await refreshBoot(); toast('Crew submitted for review', 'check'); nav('/crews/' + d.crew.id); return;
      }
      if (kind === 'chat') {
        const input = F(f, 'text'); const text = input.value.trim(); if (!text) { input.focus(); return; }
        const id = f.dataset.crew;
        const d = await API.post(`/api/crews/${encodeURIComponent(id)}/messages`, { text });
        (S.chat[id] = S.chat[id] || []).push(d.message); render({ scroll: false });
        const cl = $('#chatList'); if (cl) cl.scrollTop = cl.scrollHeight; const ni = $('#chatIn'); if (ni) ni.focus(); return;
      }
      if (kind === 'report') {
        const d = await busy(btn, () => API.post('/api/reports', { targetType: f.dataset.type, targetId: f.dataset.id, reason: F(f, 'reason').value }), 'Sending…');
        $('#reportBox').innerHTML = alertBox('ok', 'check', esc(d.message)); return;
      }
      if (kind === 'review') {
        const d = await busy(btn, () => API.post(`/api/bookings/${encodeURIComponent(f.dataset.ref)}/review`, { rating: +F(f, 'rating').value, text: F(f, 'text').value }), 'Posting…');
        S.bookings = (S.bookings || []).map((b) => (b.ref === d.booking.ref ? d.booking : b));
        await refreshBoot(); toast('Thanks for the review', 'check'); render({ scroll: false }); return;
      }
      if (kind === 'venue-msg') {
        const d = await busy(btn, () => API.post(`/api/venues/${encodeURIComponent(f.dataset.venue)}/messages`, { text: F(f, 'text').value }), 'Sending…');
        $('#msgBox').innerHTML = alertBox('info', 'info', esc(d.message)); return;
      }
      if (kind === 'venue-request') {
        const d = await busy(btn, () => API.post('/api/venue-requests', { name: F(f, 'name').value, phone: F(f, 'phone').value, sport: F(f, 'sport').value, area: F(f, 'area').value }), 'Sending…');
        $('#vr-done').innerHTML = alertBox('ok', 'check', esc(d.message)); f.reset(); return;
      }
      if (kind === 'co-details') {
        const co = S.checkout;
        co.name = F(f, 'name').value.trim(); co.phone = F(f, 'phone').value.trim(); co.email = F(f, 'email').value.trim();
        co.ageConfirmed = co.age ? F(f, 'ageConfirmed').checked : undefined;
        const errs = {};
        if (co.name.length < 2) errs.name = 'Enter the name for the booking.';
        if (!/^(?:\+92|0)3\d{2}[\s-]?\d{7}$/.test(co.phone)) errs.phone = 'Use a Pakistani mobile number, e.g. 0312 3456789.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(co.email)) errs.email = 'Enter an email for the confirmation.';
        if (co.age && !co.ageConfirmed) errs.ageConfirmed = `Confirm everyone is ${co.age} or older.`;
        if (co.total > 0 && !F(f, 'policy').checked) errs.policy = 'Confirm you’ll pay the host and have read the refund rule.';
        if (Object.keys(errs).length) { applyFieldErrors(f, { fields: errs }); return; }
        await busy(btn, () => placeOrder(), co.total ? 'Reserving…' : 'Confirming…'); return;
      }
      if (kind === 'mark-paid') {
        const ref = f.dataset.ref;
        const body = { txnId: F(f, 'txnId').value };
        if (F(f, 'from')) body.from = F(f, 'from').value;
        const box = $('#mp-err-' + CSS.escape(ref)); if (box) box.innerHTML = '';
        try {
          const d = await busy(btn, () => API.post(`/api/bookings/${encodeURIComponent(ref)}/paid`, body), 'Sending…');
          if (S.checkout && S.checkout.booking && S.checkout.booking.ref === ref) S.checkout.booking = d.booking;
          if (S.bookings) S.bookings = S.bookings.map((x) => (x.ref === ref ? d.booking : x));
          S.payOpen = null; toast('Sent. The host will confirm once they see it.', 'check'); render({ scroll: false });
        } catch (err) {
          if (err.fields && err.fields.txnId && box) { box.innerHTML = `<div class="ferr">${ic('alert')}${esc(err.fields.txnId)}</div>`; return; }
          throw err;
        }
        return;
      }
      if (kind === 'payout') {
        const d = await busy(btn, () => API.put('/api/me/payout', { payout: readPayoutForm(f) }), 'Saving…');
        S.me.payout = d.payout; toast('Payment details saved', 'check'); render({ scroll: false }); return;
      }
      if (kind === 'host-create') {
        const file = F(f, 'permit').files[0];
        if (file && file.size > 2 * 1024 * 1024) { setErr(F(f, 'permit'), 'The file must be under 2 MB.'); return; }
        const price = +F(f, 'price').value;
        const body = { title: F(f, 'title').value, cat: F(f, 'cat').value, city: F(f, 'city').value, area: F(f, 'area').value, place: F(f, 'place').value, date: F(f, 'date').value, time: F(f, 'time').value, hours: +F(f, 'hours').value, price, cap: +F(f, 'cap').value, age: +F(f, 'age').value, refund: price > 0 ? F(f, 'refund').value : 'free', desc: F(f, 'desc').value, policy: F(f, 'policy').checked };
        if (price > 0) body.payout = readPayoutForm(f);
        if (F(f, 'crewId') && F(f, 'crewId').value) body.crewId = F(f, 'crewId').value;
        if (F(f, 'lat').value && F(f, 'lng').value) { body.lat = +F(f, 'lat').value; body.lng = +F(f, 'lng').value; }
        if (file) body.permit = { name: file.name, type: file.type, dataBase64: await readFile(file) };
        const editId = f.dataset.edit;
        const d = await busy(btn, () => (editId ? API.put('/api/host/events/' + encodeURIComponent(editId), body) : API.post('/api/host/events', body)), editId ? 'Saving…' : 'Submitting…');
        if (editId) await refreshBoot().catch(() => {}); else if (body.payout) S.me.payout = body.payout;
        toast(!editId ? 'Submitted. It goes public once the admin checks it.' : d.needsReview ? 'Saved. The admin checks it again before it is public.' : 'Saved. Your listing is up to date.', 'check'); nav('/host/events'); return;
      }
    } catch (err) {
      if (err.code === 'invalid_input' && applyFieldErrors(f, err)) return;
      if (kind === 'reset' && err.status === 410) { $('#rs-err').innerHTML = `<div class="ferr">${ic('alert')}${esc(err.message)}</div><a class="link" href="/reset">Get a new link</a>`; return; }
      if (kind === 'login' && err.status === 401) { $('#li-err').innerHTML = `<div class="ferr">${ic('alert')}${esc(err.message)}</div>`; return; }
      toastErr(err);
    }
  });

  async function placeOrder() {
    const co = S.checkout;
    const body = { idempotencyKey: co.key, type: co.type, name: co.name, phone: co.phone, email: co.email };
    if (co.type === 'event') Object.assign(body, { eventId: co.itemId, tierId: co.tierId, qty: co.qty, ageConfirmed: co.ageConfirmed === true });
    else body.holdId = co.holdId;
    try {
      const d = await API.post('/api/orders', body);
      co.booking = d.booking; co.error = null; S.hold = null; S.av = {};
      await refreshBoot().catch(() => {});
      render();
    } catch (err) {
      if (err.code === 'hold_expired') { const vid = co.itemId; S.checkout = null; S.hold = null; S.av = {}; toastErr(err); nav('/venues/' + vid); return; }
      if (err.code === 'sold_out' || err.code === 'slot_unavailable') { toastErr(err); S.checkout = null; S.av = {}; await refreshBoot().catch(() => {}); nav(co.type === 'venue' ? '/venues/' + co.itemId : '/events/' + co.itemId); return; }
      throw err;
    }
  }

  /* ================= Boot ================= */
  (async function boot() {
    $('#skip').addEventListener('click', (e) => { e.preventDefault(); $('#main').focus(); });
    try {
      await loadBoot();
    } catch (err) {
      $('#main').innerHTML = `<div class="wrap page-top auth" style="text-align:center"><h1 class="display h-md">Can’t reach the <em>server.</em></h1><p class="lede" style="margin:14px auto 22px">${esc(err.message)}</p><button class="btn btn-primary" data-act="reload">Try again</button></div>`;
      return;
    }
    renderFooter();
    render({ scroll: false });
  })();
})();
