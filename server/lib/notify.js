'use strict';
const nodemailer = require('nodemailer');

/** Sample accounts have made-up addresses that could belong to a stranger, so their mail is only ever printed. */
const isSample = (to) => /^(demo|admin)@fomo\.pk$|\.invalid$/i.test(to);

/**
 * Where text messages and emails leave the app.
 * Emails go out through any SMTP account once SMTP_HOST is set (see README, "Real emails"). Until then,
 * and always for text messages, the message is printed in the terminal instead.
 */
function createNotify({ siteUrl, env = process.env }) {
  const print = (kind) => (to, message) => console.log(`[${kind}] to ${to}: ${message}`);
  if (!env.SMTP_HOST) return { siteUrl, emailConnected: false, sms: print('sms'), email: async (to, message) => print('email')(to, message) };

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
    emailConnected: true,
    sms: print('sms'),
    email: async (to, message, subject = 'A message from fomo') => isSample(to) ? print('email')(to, message) : mailer.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to: { name: '', address: to }, subject, text: message })
  };
}

module.exports = { createNotify };
