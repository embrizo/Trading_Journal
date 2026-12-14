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
  let rowEls = new Map();    // symbol → row <button>, reused across polls
  let rendered = [];         // the symbol list the DOM currently holds

  function row(sym) {
    const p = prices[sym] || {};
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(ch) ? 'muted' : (ch >= 0 ? 'up' : 'dn');
    return `<button class="wl-row${sym === active ? ' on' : ''}" data-wl="${esc(sym)}" title="${esc(sym)}">`
      + `<span class="wl-sym">${esc(shortSym(sym))}</span>`
      + `<span class="wl-last">${lastTxt(p)}</span>`
      + `<span class="wl-chg ${cls}">${chgTxt(p)}</span></button>`;
  }

  const sameList = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);

  /** Rebuild the row set — only when symbols are added or removed on the
   *  dashboard, since replacing the nodes is what drops an in-flight click. */
  function rebuild() {
    if (!symbols.length) {
      body.innerHTML = '<div class="wl-empty muted">empty — add symbols on the dashboard</div>';
      rowEls = new Map();
      rendered = [];
      return;
    }
    body.innerHTML = symbols.map(row).join('');
    rowEls = new Map();
    for (const btn of body.querySelectorAll('.wl-row')) rowEls.set(btn.dataset.wl, btn);
    rendered = symbols.slice();
  }

  /** Update one existing row's price, change and active state without replacing it. */
  function updateRow(btn, sym) {
    const p = prices[sym] || {};
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(ch) ? 'muted' : (ch >= 0 ? 'up' : 'dn');
    btn.classList.toggle('on', sym === active);
    const last = btn.querySelector('.wl-last');
    const chg = btn.querySelector('.wl-chg');
    if (last) last.textContent = lastTxt(p);
    if (chg) { chg.textContent = chgTxt(p); chg.className = `wl-chg ${cls}`; }
  }

  /** Reflect current symbols/prices/active onto the DOM. Reuses the row nodes
   *  whenever the symbol set is unchanged, so a click is never lost to a repaint
   *  landing between pointerdown and pointerup. */
  function paint() {
    if (!sameList(symbols, rendered)) { rebuild(); return; }
    for (const sym of symbols) {
      const btn = rowEls.get(sym);
      if (btn) updateRow(btn, sym);
    }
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
    // Toggle the highlight on the existing rows in place — no rebuild, so a row
    // click that triggered this load is never dropped by a node swap.
    for (const [s, btn] of rowEls) btn.classList.toggle('on', s === active);
  }

  if (timer) clearTimeout(timer);
  refresh();
  return { setActive };
}
