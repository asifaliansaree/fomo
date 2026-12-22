/* Micro-interactions: gliding pills, magnetic button, hold to confirm, slider tilt.
   The rest of the motion is CSS; this file holds the parts that need measuring or timing.
   Everything here steps aside when the person prefers reduced motion. */
import { $, $$, finePointer, reduceMotion } from '../core/util.js';
import { renderToken } from '../router.js';
import { ACT } from '../actions.js';
import { vrLabel } from '../views/venues.js';

/* Tab pill glide: one ink pill per [data-glide] group. The edge in the direction of travel moves first; the back edge catches up. */
const GLIDE = {};
export function syncGlides(animate = true) { $$('[data-glide]').forEach((box) => glide(box, animate)); }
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
