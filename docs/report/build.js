'use strict';
// Turns report.html into docs/fomo-report.pdf with an installed Chrome. Usage: node docs/report/build.js
// Set CHROME to the browser's path if it isn't found.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const found = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
if (!found) { console.error('Chrome not found. Open report.html in any browser and print it to PDF instead (A4, background graphics on).'); process.exit(1); }
const out = path.join(__dirname, '..', 'fomo-report.pdf');
execFileSync(found, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, 'file://' + path.join(__dirname, 'report.html')], { stdio: 'ignore' });
console.log('Wrote', out);
