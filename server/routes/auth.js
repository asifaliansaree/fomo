'use strict';
const auth = require('../lib/auth');
const { HttpError, Checker } = require('../lib/validate');
const { rateLimiter } = require('../lib/http');
const { isDuplicate, text } = require('../lib/db');

// The code is shown on the page while developing. FOMO_SHOW_OTP=true keeps that on in production, for a class demo without SMS.
const SHOW_DEV_CODE = process.env.FOMO_SHOW_OTP ? process.env.FOMO_SHOW_OTP === 'true' : process.env.NODE_ENV !== 'production';
const RESET_MS = 30 * 60e3;

module.exports = function register({ route, notify }) {
  // Generous limits under `npm test`, which signs up many users from one address.
  const k = process.env.NODE_ENV === 'test' ? 100 : 1;
  const limitSignup = rateLimiter(8 * k, 60e3);
  const limitVerify = rateLimiter(12 * k, 60e3);
  const limitLogin = rateLimiter(10 * k, 60e3);

  const limitReset = rateLimiter(6 * k, 60e3);

  function readPassword(c) {
    const password = typeof c.body.password === 'string' ? c.body.password : '';
    if (password.length < 8 || !/\d/.test(password)) c.fail('password', 'Use at least 8 characters with at least one number.');
    if (password.length > 200) c.fail('password', 'That password is too long.');
    return password;
  }

  route('POST', '/api/auth/signup', async ({ body, db, ip }) => {
    limitSignup(ip);
    const c = new Checker(body);
    const name = c.str('name', { min: 2, max: 60, label: 'your name' });
    const email = c.email('email');
    const phone = c.phone('phone');
    const password = readPassword(c);
    const [cities, cats] = await Promise.all([db.cities.list({ live: true }), db.categories.list()]);
    const city = c.oneOf('city', cities.map((x) => x.id), { label: 'city' });
    const catIds = cats.map((x) => x.id);
    const interests = Array.isArray(body.interests) ? body.interests.filter((i) => catIds.includes(i)) : [];
    if (!interests.length) c.fail('interests', 'Pick at least one interest.');
    c.mustBeTrue('age16', 'Confirm you are 16 or older.');
    c.mustBeTrue('terms', 'Accept the terms to continue.');
    if (email && await db.users.has({ email })) c.fail('email', 'An account with this email already exists. Log in instead.');
    c.done();

    const code = auth.otpCode();
    const challenge = {
      id: auth.randomId('ch'),
      codeHash: auth.sha256(code),
      attempts: 0,
      expiresAt: Date.now() + 10 * 60e3,
      pending: { name, email, phone, passwordHash: auth.hashPassword(password), city, interests }
    };
    await db.challenges.remove({ 'pending.email': email });
    await db.challenges.add(challenge);
    notify.sms(phone, `Verification code: ${code}  (valid 10 minutes)`);
    return {
      challengeId: challenge.id,
      phoneMasked: phone.slice(0, 4) + ' ••• ' + phone.slice(-3),
      devCode: SHOW_DEV_CODE ? code : undefined
    };
  });

  route('POST', '/api/auth/verify', async (ctx) => {
    const { body, ip, db } = ctx;
    limitVerify(ip);
    const code = String(body.code || '').trim();
    // Each try is counted in the database before the code is compared, so guesses sent at once all count.
    const ch = await db.challenges.change({ id: text(body.challengeId), expiresAt: { $gt: Date.now() } }, { $inc: { attempts: 1 } });
    if (!ch) throw new HttpError(410, 'code_expired', 'That code has expired. Go back and sign up again to get a new one.');
    if (ch.attempts > 5) throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Start again to get a new one.');
    if (!/^\d{6}$/.test(code) || auth.sha256(code) !== ch.codeHash) {
      throw new HttpError(422, 'invalid_input', 'That code doesn’t match.', { code: 'That code doesn’t match. Check the 6 digits and try again.' });
    }
    const user = {
      id: auth.randomId('u'), ...ch.pending, role: 'member', phoneVerified: true, idVerified: false,
      saved: [], prefs: { publicProfile: true, showAttendance: false, reminders: true }, createdAt: Date.now()
    };
    try { await db.users.add(user); } catch (err) {
      if (isDuplicate(err, 'email')) throw new HttpError(409, 'email_taken', 'An account with this email already exists. Log in instead.');
      throw err;
    }
    await db.challenges.remove({ id: ch.id });
    ctx.headers['Set-Cookie'] = auth.sessionCookie(await auth.createSession(db, user.id), ctx.secure);
    return { me: await auth.publicMe(db, user), __status: 201 };
  });

  route('POST', '/api/auth/login', async (ctx) => {
    const { body, ip, db } = ctx;
    const email = String(body.email || '').trim().toLowerCase();
    limitLogin(ip + '|' + email);
    const user = await db.users.get({ email });
    if (!user || !auth.verifyPassword(String(body.password || ''), user.passwordHash)) {
      throw new HttpError(401, 'bad_credentials', 'Email or password is incorrect.');
    }
    ctx.headers['Set-Cookie'] = auth.sessionCookie(await auth.createSession(db, user.id), ctx.secure);
    return { me: await auth.publicMe(db, user) };
  });

  route('POST', '/api/auth/logout', async (ctx) => {
    await auth.destroySession(ctx.db, ctx.req);
    ctx.headers['Set-Cookie'] = auth.clearCookie(ctx.secure);
    return { ok: true };
  });

  route('GET', '/api/auth/me', async ({ db, user }) => ({ me: await auth.publicMe(db, user) }));

  /** Step 1 of a password reset: a one-time link, valid for 30 minutes. Only the token's hash is stored. */
  route('POST', '/api/auth/forgot', async ({ body, db, ip }) => {
    limitReset(ip);
    const c = new Checker(body);
    const email = c.email('email');
    c.done();
    const user = await db.users.get({ email });
    if (user) {
      const token = auth.randomToken();
      await db.resets.remove({ userId: user.id });
      await db.resets.add({ tokenHash: auth.sha256(token), userId: user.id, usedAt: null, createdAt: Date.now(), expiresAt: Date.now() + RESET_MS });
      // After "#" so the browser never sends the token to a server, a log or another site.
      // Not awaited: waiting for the mail server would show, by the delay, that the account exists.
      Promise.resolve(notify.email(email, `Reset your password (valid 30 minutes): ${notify.siteUrl}/reset#${token}\n\nDidn’t ask for this? Ignore this email and nothing changes.`, 'Reset your fomo password'))
        .catch((err) => console.error(`[email] a reset link could not be sent: ${err.message}`));
    }
    // Same answer either way, so the form can't be used to discover who has an account.
    return { ok: true, message: `If that email has an account, a reset link is on its way.${notify.emailConnected ? ' Check your spam folder too.' : ' No email service is connected, so the link is printed in the terminal running the server.'}` };
  });

  /** Step 2: the link works once, and every device that was signed in is signed out. */
  route('POST', '/api/auth/reset', async ({ body, db, ip }) => {
    limitReset(ip);
    const c = new Checker(body);
    const password = readPassword(c);
    c.done();
    const now = Date.now();
    const r = await db.resets.change({ tokenHash: auth.sha256(text(body.token)), usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
    if (!r) throw new HttpError(410, 'reset_expired', 'This reset link has expired or was already used. Ask for a new one.');
    await db.users.change({ id: r.userId }, { $set: { passwordHash: auth.hashPassword(password) } });
    await Promise.all([db.sessions.remove({ userId: r.userId }), db.resets.remove({ userId: r.userId })]);
    return { ok: true, message: 'Your password was changed. Log in with the new one.' };
  });
};
