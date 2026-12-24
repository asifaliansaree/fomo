'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
// Settings from .env, if there is one. Loaded first, because the files below read them. Real environment variables win.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { createApp } = require('./app');
const { DEFAULT_URI, DEFAULT_DB } = require('./lib/db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const MONGODB_URI = process.env.MONGODB_URI || DEFAULT_URI;
const MONGODB_DB = process.env.MONGODB_DB || DEFAULT_DB;
/** Never print a username or password that may be part of the connection string. */
const shownUri = MONGODB_URI.replace(/\/\/[^@/]*@/, '//***@');

async function main() {
  // The old JSON file may hold development accounts, so a production database never starts from it.
  const importFile = process.env.NODE_ENV === 'production' ? undefined : path.join(__dirname, 'data', 'db.json');
  const app = await createApp({ mongoUri: MONGODB_URI, dbName: MONGODB_DB, importFile });
  const server = http.createServer((req, res) => {
    app.handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  let stopping = false;
  async function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(code), 1500).unref();
    server.close();
    await app.close().catch(() => {});
    process.exit(code);
  }
  process.on('SIGINT', () => shutdown());
  process.on('SIGTERM', () => shutdown());
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `\n  Port ${PORT} is already in use. Stop the other program, or start fomo with PORT=3001 npm start.\n` : err);
    shutdown(1);
  });

  server.listen(PORT, HOST, () => {
    console.log('');
    console.log(`  fomo is running at  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`  database            ${shownUri}  →  "${MONGODB_DB}"`);
    if (app.origin === 'imported') console.log('                      first run: your data from server/data/db.json was copied into MongoDB');
    if (app.origin === 'seeded') console.log('                      first run: the database was empty, so starting content was added');
    console.log('');
    if (process.env.NODE_ENV !== 'production') {
      console.log('  Demo logins (local only):');
      console.log('    member       demo@fomo.pk  / demo12345');
      console.log('    trust team   admin@fomo.pk / admin12345');
      console.log('');
    }
    for (const [name, on] of [['Emails', app.notify.emailConnected], ['Texts', app.notify.smsConnected]]) console.log(`  ${name.padEnd(8)}${on ? 'sent for real' : 'not connected: printed here instead'}`);
    console.log('  Press Ctrl+C to stop.');
    console.log('');
  });
}

main().catch((err) => {
  if (/ServerSelection|NetworkError/.test(err.name || '')) {
    console.error(`\n  Can’t reach MongoDB at ${shownUri}.\n  Start MongoDB Community Server, then run npm start again:\n\n    macOS (Homebrew)   brew services start mongodb-community\n    Windows (admin)    net start MongoDB\n    Linux              sudo systemctl start mongod\n\n  (${err.message})\n`);
  } else console.error(err);
  process.exit(1);
});
