'use strict';
// Sends one sample reminder, to check the email settings in .env. Usage: npm run mail:test -- you@example.com
const { createNotify } = require('./lib/notify');
const { reminderEmail } = require('./lib/reminders');

async function main() {
  const to = process.argv[2];
  if (!/^\S+@\S+\.\S+$/.test(to || '')) throw new Error('Add the address to send to: npm run mail:test -- you@example.com');
  const notify = createNotify({ siteUrl: (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '') });
  if (!notify.emailConnected) throw new Error('Neither SMTP_HOST nor BREVO_API_KEY is set in .env, so no email can be sent.');
  const sample = { ref: 'FOMO-SAMPLE', title: 'Sample plan (test email)', whenTs: Date.now() + 864e5, place: 'Margalla Hills', line: 'RSVP × 1', status: 'confirmed' };
  const mail = reminderEmail({ name: 'there' }, sample, notify.siteUrl);
  await notify.email(to, mail.message, mail.subject);
  console.log(`Sent a sample reminder to ${to}. Check the spam folder too.`);
}

main().catch((err) => { console.error(`Not sent: ${err.message}`); process.exitCode = 1; });
