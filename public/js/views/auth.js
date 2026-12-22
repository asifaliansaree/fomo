/* Sign up, log in and password reset. */
import { ic } from '../core/icons.js';
import { esc } from '../core/util.js';
import { cityOpts, S } from '../core/state.js';
import { alertBox, field } from '../components/cards.js';

export const withNext = (path, next) => next ? `${path}?next=${encodeURIComponent(next)}` : path;
/** Where to go after signing in: only same-site paths, never another origin. */
export function nextPath() { const n = new URLSearchParams(location.search).get('next'); return n && n.startsWith('/') && !n.startsWith('//') ? n : null; }
export function gate(title, body, after) {
  return `<div class="wrap page-top"><div class="auth ta-center pt-30"><span class="ic-circle">${ic('lock')}</span><h1 class="display h-md">${title}</h1><p class="lede m-14-auto-26">${body}</p><div class="row-wrap jc-center"><a class="btn btn-primary" href="${esc(withNext('/signup', after))}">Create an account</a><a class="btn btn-ghost" href="${esc(withNext('/login', after))}">Log in</a></div></div></div>`;
}
export function viewSignup() {
  if (S.me) return `<div class="wrap page-top auth"><h1 class="display h-md">You’re <em>signed in.</em></h1><p class="lede mt-12">Signed in as ${esc(S.me.name)}.</p><a class="btn btn-primary mt-20" href="/account">Go to your profile</a></div>`;
  if (S.otp) {
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · verify your number</p><h1 class="display h-md mt-10">Check your <em>phone.</em></h1><p class="lede mt-12">We sent a 6-digit code to ${esc(S.otp.phoneMasked)}. In this local build there is no SMS service: the code is printed in the terminal running the server.</p>
      ${S.otp.devCode ? alertBox('info', 'info', `Development mode: your code is <b class="mono">${esc(S.otp.devCode)}</b>`) : ''}
      <form class="box stack mt-24" data-form="otp" novalidate>${field('otp', 'Verification code', '<input id="otp" class="field mono code-input" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits">')}<button class="btn btn-primary btn-block" type="submit">Verify and finish</button><button class="btn btn-ghost btn-block" type="button" data-act="otp-back">Change details</button></form></div>`;
  }
  const d = S.signDraft || {};
  return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · create your account</p><h1 class="display h-md mt-10">Show up for <em>something.</em></h1><p class="lede mt-12">${nextPath() ? 'Create an account to continue. ' : ''}You’ll verify your mobile number next.</p>
    <form class="box form-grid mt-24" data-form="signup" novalidate>
      ${field('su-name', 'Full name', `<input id="su-name" class="field" name="name" autocomplete="name" value="${esc(d.name || '')}">`, 'full')}
      ${field('su-email', 'Email', `<input id="su-email" class="field" type="email" name="email" autocomplete="email" value="${esc(d.email || '')}">`, 'full')}
      ${field('su-phone', 'Mobile number', `<input id="su-phone" class="field" type="tel" name="phone" autocomplete="tel" placeholder="0312 3456789" value="${esc(d.phone || '')}">`, '', 'We verify it with a code.')}
      ${field('su-city', 'City', `<select id="su-city" class="field" name="city">${cityOpts(S.city)}</select>`)}
      ${field('su-pass', 'Password', '<input id="su-pass" class="field" type="password" name="password" autocomplete="new-password">', 'full', 'At least 8 characters, including a number.')}
      <div class="full"><span class="flabel">Interests</span><div class="row-wrap" role="group" aria-label="Interests">${S.boot.categories.map((c) => `<label class="chip cur-pointer"><input type="checkbox" name="interests" value="${c.id}"${(d.interests || []).includes(c.id) ? ' checked' : ''}>${esc(c.short)}</label>`).join('')}</div><div class="fhint" id="su-interests-msg" data-hint="Pick at least one. We use these to sort your feed, nothing more.">Pick at least one. We use these to sort your feed, nothing more.</div></div>
      <label class="check full"><input type="checkbox" name="age16" id="su-age16"> I’m 16 or older. Under-18s need a parent or guardian to pay.</label>
      <label class="check full"><input type="checkbox" name="terms" id="su-terms"> I agree to the terms, refund rules and <a class="link" href="/safety/rules">community rules</a>.</label>
      <div class="full stack gap-12"><div id="su-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Continue</button><p class="muted ta-center m-0 fs-14">Already have an account? <a class="link" href="${esc(withNext('/login', nextPath()))}">Log in</a></p></div></form></div>`;
}
export function viewLogin() {
  if (S.me) return viewSignup();
  return `<div class="wrap page-top auth"><h1 class="display h-md">Welcome <em>back.</em></h1><p class="lede mt-12">${nextPath() ? 'Log in to continue.' : 'Log in to see your plans and crews.'}</p>
    <form class="box stack mt-24" data-form="login" novalidate>${field('li-email', 'Email', '<input id="li-email" class="field" type="email" name="email" autocomplete="email">')}${field('li-pass', 'Password', '<input id="li-pass" class="field" type="password" name="password" autocomplete="current-password">')}
      <div id="li-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Log in</button><a class="btn btn-ghost btn-block" href="/reset">Forgot password?</a>
      ${['localhost', '127.0.0.1'].includes(location.hostname) ? `<p class="note">${ic('info')}Local demo accounts: demo@fomo.pk / demo12345 (member) and admin@fomo.pk / admin12345 (trust team).</p>` : ''}
      <p class="muted ta-center m-0 fs-14">New here? <a class="link" href="${esc(withNext('/signup', nextPath()))}">Create an account</a></p></form></div>`;
}

/** Two steps on one address: ask for a link, then (arriving from the link, /reset#token) choose a new password. */
export function viewReset() {
  if (location.hash.length > 1) {
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · new password</p><h1 class="display h-md">Choose a new <em>password.</em></h1><p class="lede">This link works once. Changing the password signs you out everywhere else.</p>
      <form class="box stack" data-form="reset" novalidate>${field('rs-pass', 'New password', '<input id="rs-pass" class="field" type="password" name="password" autocomplete="new-password">', '', 'At least 8 characters, including a number.')}<div id="rs-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Change password</button></form></div>`;
  }
  return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · find your account</p><h1 class="display h-md">Forgot your <em>password?</em></h1><p class="lede">Enter your email and we’ll make a one-time link that is valid for 30 minutes.</p>
    <form class="box stack" data-form="forgot" novalidate>${field('fg-email', 'Email', `<input id="fg-email" class="field" type="email" name="email" autocomplete="email" value="${esc(S.me ? S.me.email : '')}">`)}<div id="fg-done" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Send reset link</button><a class="btn btn-ghost btn-block" href="/login">Back to log in</a></form></div>`;
}
