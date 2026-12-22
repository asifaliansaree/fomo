'use strict';
/**
 * Where text messages and emails leave the app. No provider is connected, so both are printed in the
 * terminal. To send real ones, change only this file.
 */
function terminalNotify({ siteUrl }) {
  const print = (kind) => (to, message) => console.log(`[${kind}] to ${to}: ${message}`);
  return { siteUrl, sms: print('sms'), email: print('email') };
}

module.exports = { terminalNotify };
