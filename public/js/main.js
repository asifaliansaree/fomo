/* Starts the app. */
import { $, esc } from './core/util.js';
import { loadBoot } from './core/state.js';
import { renderFooter } from './components/shell.js';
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
  renderFooter();
  render({ scroll: false });
})();
