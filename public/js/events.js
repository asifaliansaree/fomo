/* Page-wide listeners that pass clicks, keys and input on to the right action. */
import { closeLayer, closeMenu, collapseSearch, openMenu, sxOpen, toast, toastErr } from './components/shell.js';
import { ACT, F, refreshCrews, rerenderDiscover, setErr, updatePreview } from './actions.js';
import { $, $$, esc } from './core/util.js';
import { nav, render } from './router.js';
import { API } from './core/api.js';
import { FDEF, S } from './core/state.js';
import { refreshResults, syncDiscoverUrl } from './views/discover.js';
import { askLocation } from './core/nearby.js';
import { renderBW } from './components/booking-widget.js';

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
