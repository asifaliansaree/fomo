/* What happens when a form is submitted. Each data-form="name" has a branch here. */
import { applyFieldErrors, busy, clearFormErrors, F, refreshBoot, setErr } from './actions.js';
import { FDEF, S } from './core/state.js';
import { nav, render } from './router.js';
import { $, $$, esc } from './core/util.js';
import { closeLayer, collapseSearch, toast, toastErr } from './components/shell.js';
import { API } from './core/api.js';
import { nextPath } from './views/auth.js';
import { alertBox } from './components/cards.js';
import { ic } from './core/icons.js';
import { readPayoutForm } from './components/payout.js';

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
