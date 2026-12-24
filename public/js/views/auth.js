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
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · enter your code</p><h1 class="display h-md mt-10">Check your <em>${S.otp.channel}.</em></h1><p class="lede mt-12">${S.otp.delivered ? `We sent a 6-digit code to <b>${esc(S.otp.sentTo)}</b>. It works for 10 minutes.${S.otp.channel === 'email' ? ' Check your spam folder too.' : ''}` : `Your 6-digit code is for <b>${esc(S.otp.sentTo)}</b>. No ${S.otp.channel === 'email' ? 'email' : 'SMS'} service is connected, so it is printed in the terminal running the server.`}</p>
      ${S.otp.devCode ? '<div class="mt-20">' + alertBox('info', 'info', `Development mode: your code is <b class="mono">${esc(S.otp.devCode)}</b>`) + '</div>' : ''}
      <form class="box stack mt-24" data-form="otp" novalidate>${field('otp', 'Verification code', '<input id="otp" class="field mono code-input" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits">')}<button class="btn btn-primary btn-block" type="submit">Verify and finish</button><button class="btn btn-ghost btn-block" type="button" data-act="otp-back">Change details</button></form></div>`;
  }
  const d = S.signDraft || {};
  return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · create your account</p><h1 class="display h-md mt-10">Show up for <em>something.</em></h1><p class="lede mt-12">${nextPath() ? 'Create an account to continue. ' : ''}We’ll send a 6-digit code to the email or number you use.</p>
    <form class="box form-grid mt-24" data-form="signup" novalidate>
      ${field('su-name', 'Full name', `<input id="su-name" class="field" name="name" autocomplete="name" value="${esc(d.name || '')}">`, 'full')}
      ${field('su-contact', 'Email or mobile number', `<input id="su-contact" class="field" type="text" name="contact" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="name@example.com or 0312 3456789" value="${esc(d.contact || '')}">`, 'full', 'Your code goes here. You’ll log in with it too.')}
      ${field('su-city', 'City', `<select id="su-city" class="field" name="city">${cityOpts(S.city)}</select>`, 'full')}
      ${field('su-pass', 'Password', '<input id="su-pass" class="field" type="password" name="password" autocomplete="new-password">', 'full', 'At least 8 characters, including a number.')}
      <div class="full"><span class="flabel">Interests</span><div class="row-wrap" role="group" aria-label="Interests">${S.boot.categories.map((c) => `<label class="chip cur-pointer"><input type="checkbox" name="interests" value="${c.id}"${(d.interests || []).includes(c.id) ? ' checked' : ''}>${esc(c.short)}</label>`).join('')}</div><div class="fhint" id="su-interests-msg" data-hint="Pick at least one. We use these to sort your feed, nothing more.">Pick at least one. We use these to sort your feed, nothing more.</div></div>
      <label class="check full"><input type="checkbox" name="age16" id="su-age16"> I’m 16 or older. Under-18s need a parent or guardian to pay.</label>
      <label class="check full"><input type="checkbox" name="terms" id="su-terms"> I agree to the terms, refund rules and <a class="link" href="/safety/rules">community rules</a>.</label>
      <div class="full stack gap-12"><div id="su-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Continue</button><p class="muted ta-center m-0 fs-14">Already have an account? <a class="link" href="${esc(withNext('/login', nextPath()))}">Log in</a></p></div></form></div>`;
}
export function viewLogin() {
  if (S.me) return viewSignup();
  return `<div class="wrap page-top auth"><h1 class="display h-md">Welcome <em>back.</em></h1><p class="lede mt-12">${nextPath() ? 'Log in to continue.' : 'Log in to see your plans and crews.'}</p>
    <form class="box stack mt-24" data-form="login" novalidate>${field('li-contact', 'Email or mobile number', '<input id="li-contact" class="field" type="text" name="contact" autocomplete="username" autocapitalize="none" spellcheck="false">')}${field('li-pass', 'Password', '<input id="li-pass" class="field" type="password" name="password" autocomplete="current-password">')}
      <div id="li-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Log in</button><a class="btn btn-ghost btn-block" href="/reset">Forgot password?</a>
      ${S.boot.demo ? `<button type="button" class="btn btn-ink btn-block" data-act="demo-login">Try it with the demo account</button>` : ''}
      ${['localhost', '127.0.0.1'].includes(location.hostname) && !S.boot.demo ? `<p class="note">${ic('info')}Local demo accounts: demo@fomo.pk / demo12345 (member) and admin@fomo.pk / admin12345 (trust team).</p>` : ''}
      <p class="muted ta-center m-0 fs-14">New here? <a class="link" href="${esc(withNext('/signup', nextPath()))}">Create an account</a></p></form></div>`;
}

/** Two steps on one address: ask for a link, then (arriving from the link, /reset#token) choose a new password. */
export function viewReset() {
  if (location.hash.length > 1) {
    return `<div class="wrap page-top auth"><p class="eyebrow">Step 2 of 2 · new password</p><h1 class="display h-md">Choose a new <em>password.</em></h1><p class="lede">This link works once. Changing the password signs you out everywhere else.</p>
      <form class="box stack" data-form="reset" novalidate>${field('rs-pass', 'New password', '<input id="rs-pass" class="field" type="password" name="password" autocomplete="new-password">', '', 'At least 8 characters, including a number.')}<div id="rs-err" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Change password</button></form></div>`;
  }
  return `<div class="wrap page-top auth"><p class="eyebrow">Step 1 of 2 · find your account</p><h1 class="display h-md">Forgot your <em>password?</em></h1><p class="lede">Enter the email or mobile number you signed up with. We’ll send a one-time link that works for 30 minutes.</p>
    <form class="box stack" data-form="forgot" novalidate>${field('fg-contact', 'Email or mobile number', `<input id="fg-contact" class="field" type="text" name="contact" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(S.me ? S.me.email || S.me.phone : '')}">`)}<div id="fg-done" aria-live="polite"></div><button class="btn btn-primary btn-block" type="submit">Send reset link</button><a class="btn btn-ghost btn-block" href="/login">Back to log in</a></form></div>`;
}
