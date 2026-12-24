/* Starts the app. */
import { $, esc } from './core/util.js';
import { loadBoot, S } from './core/state.js';
import { renderFooter } from './components/shell.js';
import { resumeLocation } from './core/nearby.js';
import { render } from './router.js';
import './components/motion.js';
import './events.js';
import './forms.js';

$('#webfonts').media = 'all';

(async function boot() {
  $('#skip').addEventListener('click', (e) => { e.preventDefault(); $('#main').focus(); });
  try {
    await loadBoot();
  } catch (err) {
    $('#main').innerHTML = `<div class="wrap page-top auth ta-center"><h1 class="display h-md">Can’t reach the <em>server.</em></h1><p class="lede m-14-auto-22">${esc(err.message)}</p><button class="btn btn-primary" data-act="reload">Try again</button></div>`;
    return;
  }
  if (S.boot.demo) $('#nav').insertAdjacentHTML('beforebegin', '<p class="demo-bar">Class demo with sample listings. Please don’t send real money to anyone here.</p>');
  renderFooter();
  render({ scroll: false });
  resumeLocation();
})();
