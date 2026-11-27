// The right-hand watchlist: the same /api/watchlist the dashboard polls, rendered
// as symbol · last · 24h %. A row click charts that instrument; the active symbol
// is highlighted. Read-only — adding/removing symbols stays on the dashboard.

import { getJSON } from './api.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** "SOL-USDT-SWAP" → "SOL": the base coin is enough in a 240px rail. */
function shortSym(sym) {
  return String(sym || '').replace(/-USDT(-SWAP)?$/i, '').replace(/-USD(-SWAP)?$/i, '');
}

/** Up to ~6 significant digits, the exchange-ticker convention — a sub-dollar coin
 *  keeps its small figures and BTC does not show cents it never quotes. */
function lastTxt(p) {
  if (!p || p.last == null || !Number.isFinite(+p.last)) return '–';
  return (+p.last).toLocaleString(undefined, { maximumSignificantDigits: 6 });
}

function chgTxt(p) {
  const ch = p && p.change24h;
  return ch == null || !Number.isFinite(ch) ? '' : (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%';
}

/** Mount the watchlist in `el`, calling `onPick(symbol)` when a row is clicked.
 *  Returns `{ setActive }`; the page calls it after every load so the row for the
 *  charted symbol stays lit. Polling cadence comes from the server (poll_seconds). */
export function attachWatchlist({ el, onPick }) {
  const body = el.querySelector('#wl-body');
  const updated = el.querySelector('#wl-updated');
  let symbols = [];
  let prices = {};
  let active = '';
  let timer = null;

  function row(sym) {
    const p = prices[sym] || {};
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(ch) ? 'muted' : (ch >= 0 ? 'up' : 'dn');
    return `<button class="wl-row${sym === active ? ' on' : ''}" data-wl="${esc(sym)}" title="${esc(sym)}">`
      + `<span class="wl-sym">${esc(shortSym(sym))}</span>`
      + `<span class="wl-last">${lastTxt(p)}</span>`
      + `<span class="wl-chg ${cls}">${chgTxt(p)}</span></button>`;
  }

  function paint() {
    body.innerHTML = symbols.length
      ? symbols.map(row).join('')
      : '<div class="wl-empty muted">empty — add symbols on the dashboard</div>';
  }

  async function refresh() {
    let secs = 5;
    try {
      const d = await getJSON('/api/watchlist');
      symbols = d.symbols || [];
      prices = d.prices || {};
      secs = d.poll_seconds || secs;
      updated.textContent = d.updated ? new Date(d.updated).toLocaleTimeString() : '';
      paint();
    } catch {
      // A watchlist blip must not disturb the chart; keep the last rows and retry.
    } finally {
      timer = setTimeout(refresh, Math.max(2, secs) * 1000);
    }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-wl]');
    if (b && onPick) onPick(b.dataset.wl);
  });

  function setActive(sym) {
    if (sym === active) return;
    active = sym || '';
    paint();
  }

  if (timer) clearTimeout(timer);
  refresh();
  return { setActive };
}
