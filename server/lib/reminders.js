'use strict';
const { DAY, pk } = require('./time');

const REMIND_BEFORE_MS = DAY;
const MAX_TRIES = 5;
const RETRY_MS = 10 * 60e3;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Saturday 26 December, 6:30 PM", in Pakistan time. */
function whenText(ts) {
  const p = pk(ts);
  return `${DAYS[p.dow]} ${p.d} ${MONTHS[p.m]}, ${p.h % 12 || 12}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}`;
}

function reminderEmail(user, b, siteUrl) {
  return {
    subject: `Reminder: ${b.title}, ${whenText(b.whenTs)}`,
    text: `fomo reminder: ${b.title}, ${whenText(b.whenTs)}, ${b.place}. Ref ${b.ref}. ${siteUrl}/account/bookings`,
    message: [
      `Hi ${user.name},`, '',
      'Your plan is coming up:', '',
      b.title, `When: ${whenText(b.whenTs)} (Pakistan time)`, `Where: ${b.place}`, `Booking: ${b.line}, reference ${b.ref}`,
      ...(b.status === 'payment_sent' ? ['', 'The host hasn’t confirmed your payment yet.'] : []), '',
      `See or cancel your booking: ${siteUrl}/account/bookings`,
      `Turn off reminders: ${siteUrl}/account/settings`
    ].join('\n')
  };
}

/**
 * Emails everyone (or texts them, if they signed up with a number) whose plan starts within 24 hours, once per booking. Runs every minute.
 * Skipped: unpaid and cancelled bookings, people who switched reminders off, and plans booked with less than
 * 24 hours to go. If the server was off at the 24-hour mark, the reminder goes out when it is back.
 */
async function sendReminders(db, notify, now = Date.now()) {
  const due = await db.bookings.list({
    status: { $in: ['confirmed', 'payment_sent'] }, whenTs: { $gt: now, $lte: now + REMIND_BEFORE_MS },
    remindedAt: null,
    reminderTries: { $not: { $gte: MAX_TRIES } }, reminderRetryAt: { $not: { $gt: now } },
    userId: { $type: 'string' },
    $expr: { $lt: ['$createdAt', { $subtract: ['$whenTs', REMIND_BEFORE_MS] }] }
  }, { sort: { whenTs: 1 } });

  let sent = 0;
  for (const b of due) {
    const user = await db.users.get({ id: b.userId });
    if (!user || !user.prefs || !user.prefs.reminders) continue;
    // Claim it first, so two overlapping runs can't both send it. Checks again that it wasn't cancelled meanwhile.
    const mine = await db.bookings.change({ ref: b.ref, status: b.status, remindedAt: null }, { $set: { remindedAt: now }, $inc: { reminderTries: 1 } });
    if (!mine) continue;
    const mail = reminderEmail(user, b, notify.siteUrl);
    try { await (user.email ? notify.email(user.email, mail.message, mail.subject) : notify.sms(user.phone, mail.text)); sent++; } catch (err) {
      console.error(`[reminder] ${b.ref} could not be sent: ${err.message}`);
      await db.bookings.change({ ref: b.ref }, { $set: { remindedAt: null, reminderRetryAt: now + RETRY_MS * mine.reminderTries } }); // wait longer each time
    }
  }
  return sent;
}

module.exports = { sendReminders, reminderEmail, whenText };
