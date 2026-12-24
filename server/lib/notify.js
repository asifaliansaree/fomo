'use strict';
const nodemailer = require('nodemailer');

/** Sample accounts have made-up addresses that could belong to a stranger, so their mail is only ever printed. */
const isSample = (to) => /^(demo|admin)@fomo\.pk$|\.invalid$/i.test(to);

const isSamplePhone = (to) => /^(03000000000|03111111111|030000001\d\d)$/.test(to);

/** Sends a text with Twilio's Messages API. Numbers are stored as 03XXXXXXXXX and sent as +923XXXXXXXXX. */
function twilio(env, print) {
  const url = `${env.TWILIO_API_URL || 'https://api.twilio.com'}/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`;
  const login = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN || ''}`).toString('base64');
  return async (to, message) => {
    if (isSamplePhone(to)) return print(to, message);
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(15e3), headers: { Authorization: `Basic ${login}` },
      body: new URLSearchParams({ To: to.replace(/^0/, '+92'), From: env.TWILIO_FROM || '', Body: message })
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(`Twilio answered ${res.status}${e.message ? `: ${e.message}` : ''}`); }
  };
}

/** Sends an email with Brevo's API. It uses HTTPS, which works on free hosts that block the SMTP ports. */
function brevo(env, print) {
  const from = String(env.MAIL_FROM || env.SMTP_USER || '');
  const sender = { name: from.includes('<') ? from.split('<')[0].trim() || 'fomo' : 'fomo', email: from.replace(/^.*<|>.*$/g, '').trim() };
  return async (to, message, subject = 'A message from fomo') => {
    if (isSample(to)) return print(to, message);
    const res = await fetch(`${env.BREVO_API_URL || 'https://api.brevo.com'}/v3/smtp/email`, {
      method: 'POST', signal: AbortSignal.timeout(15e3), headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: message })
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(`Brevo answered ${res.status}${e.message ? `: ${e.message}` : ''}`); }
  };
}

/**
 * Where text messages and emails leave the app.
 * Emails go out through any SMTP account once SMTP_HOST is set, and texts through Twilio once TWILIO_ACCOUNT_SID is
 * set (see README, "Real emails and texts"). Hosts that block SMTP can use Brevo's web API instead (BREVO_API_KEY). Until then each message is printed in the terminal instead.
 */
function createNotify({ siteUrl, env = process.env }) {
  const print = (kind) => (to, message) => console.log(`[${kind}] to ${to}: ${message}`);
  const texts = { smsConnected: !!env.TWILIO_ACCOUNT_SID, sms: env.TWILIO_ACCOUNT_SID ? twilio(env, print('sms')) : async (to, message) => print('sms')(to, message) };
  if (env.BREVO_API_KEY) return { siteUrl, ...texts, emailConnected: true, email: brevo(env, print('email')) };
  if (!env.SMTP_HOST) return { siteUrl, ...texts, emailConnected: false, email: async (to, message) => print('email')(to, message) };

  const port = Number(env.SMTP_PORT) || 587;
  const mailer = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465,
    // Never send the password or an email unencrypted, except to a mail server on this computer.
    requireTLS: port !== 465 && !['127.0.0.1', 'localhost'].includes(env.SMTP_HOST),
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10e3, greetingTimeout: 10e3, socketTimeout: 20e3
  });
  return {
    siteUrl,
    ...texts,
    emailConnected: true,
    email: async (to, message, subject = 'A message from fomo') => isSample(to) ? print('email')(to, message) : mailer.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to: { name: '', address: to }, subject, text: message })
  };
}

module.exports = { createNotify };
