// TradingView-style right-hand Watchlist:
// - 4 columns: Symbol (with flag bookmark + coin badge), Last, Chg, Chg%
// - Daily change anchored at 07:00 GMT+7 (00:00 UTC) from /api/watchlist
// - Inline `+` add symbol & hover `✕` remove symbol when writes are on
// - Selected Symbol Detail Card at the bottom (big price, Chg / Chg%, exchange pill, GMT+7 time)

import { getJSON, postJSON } from './api.js';
import { priceDecimals, fmt } from './format.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FLAGS_KEY = 'chart_wl_flags_v1';
const AVATAR_COLORS = ['#2a9d8f', '#2962ff', '#e9c46a', '#a78bfa', '#f4a261', '#4cc9f0', '#e76f51', '#f472b6'];

function loadFlags() {
  try { return new Set(JSON.parse(localStorage.getItem(FLAGS_KEY) || '[]')); } catch { return new Set(); }
}
function saveFlags(set) {
  try { localStorage.setItem(FLAGS_KEY, JSON.stringify([...set])); } catch { /* private mode */ }
}

/** "SOL-USDT-SWAP" → "SOLUSDT" (TradingView crypto ticker style). */
function tvSym(sym) {
  return String(sym || '').replace(/-SWAP$/i, '').replace(/-/g, '').toUpperCase();
}
function baseCoin(sym) {
  return String(sym || '').replace(/-USDT(-SWAP)?$/i, '').replace(/-USD(-SWAP)?$/i, '').toUpperCase();
}
function avatarColor(coin) {
  let h = 0;
  for (let i = 0; i < coin.length; i++) h = (h * 31 + coin.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function fmtPrice(v) {
  if (v == null || !Number.isFinite(+v)) return '–';
  const n = +v;
  return fmt(n, priceDecimals(n));
}
function fmtChg(p) {
  const c = p && p.chg;
  if (c == null || !Number.isFinite(+c)) return '–';
  const n = +c;
  const ref = Math.abs(n) > 0 ? Math.abs(n) : (Math.abs(+(p.last || 0)) || 1);
  const d = Math.min(6, priceDecimals(ref));
  return (n > 0 ? '+' : '') + n.toFixed(d);
}
function fmtPct(p) {
  const ch = p && p.change24h;
  if (ch == null || !Number.isFinite(+ch)) return '–';
  const n = +ch;
  return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
}
function gmt7Clock(ms) {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString();
  }
}

export function attachWatchlist({ el, onPick, onAlerts, canWrite = false, getExchange, setStatus }) {
  const body = el.querySelector('#wl-body');
  const detail = el.querySelector('#wl-detail');
  const updated = el.querySelector('#wl-updated');
  const addWrap = el.querySelector('#wl-add-wrap');
  const addBtn = el.querySelector('#wl-plus');
  const addInput = el.querySelector('#wl-add-in');

  let symbols = [];
  let prices = {};
  let active = '';
  let lastUpdated = null;
  let timer = null;
  let rowEls = new Map();
  let rendered = [];
  let dragSym = null;
  const flags = loadFlags();

  if (addBtn && !canWrite) addBtn.style.display = 'none';

  function rowHtml(sym) {
    const p = prices[sym] || {};
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(+ch) ? 'muted' : (+ch >= 0 ? 'up' : 'dn');
    const coin = baseCoin(sym);
    const flagged = flags.has(sym);
    const rm = canWrite ? `<span class="wl-rm" data-wl-rm="${esc(sym)}" title="Remove">✕</span>` : '';
    const dragAttr = canWrite ? ' draggable="true"' : '';
    return `<div class="wl-row${sym === active ? ' on' : ''}${canWrite ? ' has-rm' : ''}"${dragAttr} data-wl="${esc(sym)}" role="button" tabindex="0" title="${esc(sym)}">
      <span class="wl-flag${flagged ? ' on' : ''}" data-wl-flag="${esc(sym)}" title="Flag"></span>
      <span class="wl-av" style="background:${avatarColor(coin)}">${esc(coin.slice(0, 2))}</span>
      <span class="wl-sym">${esc(tvSym(sym))}</span>
      <span class="wl-last">${fmtPrice(p.last)}</span>
      <span class="wl-chg-abs ${cls}">${fmtChg(p)}</span>
      <span class="wl-chg ${cls}">${fmtPct(p)}</span>${rm}
    </div>`;
  }

  function renderDetail() {
    if (!detail) return;
    const sym = active || symbols[0] || '';
    if (!sym) { detail.innerHTML = ''; return; }
    const p = prices[sym] || {};
    const coin = baseCoin(sym);
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(+ch) ? 'muted' : (+ch >= 0 ? 'up' : 'dn');
    const ex = String((getExchange && getExchange()) || 'EXCHANGE').toUpperCase();
    const clk = gmt7Clock(lastUpdated || Date.now());
    detail.innerHTML = `
      <div class="wd-top">
        <span class="wd-av" style="background:${avatarColor(coin)}">${esc(coin.slice(0, 2))}</span>
        <div class="wd-titles">
          <div class="wd-sym">${esc(tvSym(sym))}</div>
          <div class="wd-sub muted">${esc(coin)} / USDT · Perpetual</div>
        </div>
      </div>
      <div class="wd-pills">
        <span class="wd-ex">${esc(ex)}</span>
        <span class="wd-open">● Open</span>
      </div>
      <div class="wd-price-row">
        <span class="wd-price ${cls}">${fmtPrice(p.last)}</span>
        <span class="wd-unit muted">USDT</span>
      </div>
      <div class="wd-chg-row ${cls}">
        <span>${fmtChg(p)}</span>
        <span>${fmtPct(p)}</span>
      </div>
      <div class="wd-foot muted">Since 07:00 GMT+7 · As of today at ${esc(clk)} GMT+7</div>`;
  }

  const sameList = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);

  function rebuild() {
    if (!symbols.length) {
      const msg = canWrite ? 'Empty — click + to add a symbol' : 'Empty watchlist';
      body.innerHTML = `<div class="wl-empty muted">${msg}</div>`;
      rowEls = new Map();
      rendered = [];
      renderDetail();
      return;
    }
    body.innerHTML = `<div class="wl-sec muted">▾ CRYPTO (${symbols.length})</div>` + symbols.map(rowHtml).join('');
    rowEls = new Map();
    for (const r of body.querySelectorAll('.wl-row')) rowEls.set(r.dataset.wl, r);
    rendered = symbols.slice();
    renderDetail();
  }

  function updateRow(r, sym) {
    const p = prices[sym] || {};
    const ch = p.change24h;
    const cls = ch == null || !Number.isFinite(+ch) ? 'muted' : (+ch >= 0 ? 'up' : 'dn');
    r.classList.toggle('on', sym === active);
    const last = r.querySelector('.wl-last');
    const abs = r.querySelector('.wl-chg-abs');
    const pct = r.querySelector('.wl-chg');
    if (last) last.textContent = fmtPrice(p.last);
    if (abs) { abs.textContent = fmtChg(p); abs.className = `wl-chg-abs ${cls}`; }
    if (pct) { pct.textContent = fmtPct(p); pct.className = `wl-chg ${cls}`; }
  }

  function paint() {
    if (!sameList(symbols, rendered)) { rebuild(); return; }
    for (const sym of symbols) {
      const r = rowEls.get(sym);
      if (r) updateRow(r, sym);
    }
    renderDetail();
  }

  async function refresh() {
    let secs = 5;
    try {
      const d = await getJSON('/api/watchlist');
      symbols = d.symbols || [];
      prices = d.prices || {};
      secs = d.poll_seconds || secs;
      lastUpdated = d.updated || null;
      if (updated) updated.textContent = lastUpdated ? gmt7Clock(lastUpdated) : '';
      if (onAlerts && Array.isArray(d.alerts)) onAlerts(d.alerts);
      if (!dragSym) paint();
    } catch {
      // keep last rows and retry
    } finally {
      if (timer) clearTimeout(timer);
      timer = setTimeout(refresh, Math.max(2, secs) * 1000);
    }
  }

  async function addSymbol(raw) {
    const s = String(raw || '').trim().toUpperCase().replace(/\//g, '-');
    if (!s || !canWrite) return;
    let sym;
    if (s.includes('-')) {
      sym = s.endsWith('-USDT') ? `${s}-SWAP` : s;
    } else {
      const base = s.length > 4 && s.endsWith('USDT') ? s.slice(0, -4) : s;
      sym = `${base}-USDT-SWAP`;
    }
    try {
      const d = await postJSON('/api/watchlist', { action: 'add', symbol: sym });
      if (d && d.symbols) { symbols = d.symbols; paint(); }
      if (addInput) addInput.value = '';
      if (addWrap) addWrap.classList.remove('open');
      await refresh();
    } catch (e) {
      if (setStatus) setStatus(`watchlist add failed: ${e.message}`, true);
    }
  }

  if (addBtn && addWrap && addInput) {
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = addWrap.classList.toggle('open');
      if (open) addInput.focus();
    });
    addInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addSymbol(addInput.value); }
      if (e.key === 'Escape') addWrap.classList.remove('open');
    });
    const goBtn = addWrap.querySelector('#wl-add-go');
    if (goBtn) goBtn.addEventListener('click', () => addSymbol(addInput.value));
  }

  el.addEventListener('click', async (e) => {
    const fl = e.target.closest('[data-wl-flag]');
    if (fl) {
      e.stopPropagation();
      const sym = fl.dataset.wlFlag;
      if (flags.has(sym)) flags.delete(sym); else flags.add(sym);
      saveFlags(flags);
      fl.classList.toggle('on', flags.has(sym));
      return;
    }
    const rm = e.target.closest('[data-wl-rm]');
    if (rm) {
      e.stopPropagation();
      try {
        const d = await postJSON('/api/watchlist', { action: 'remove', symbol: rm.dataset.wlRm });
        if (d && d.symbols) { symbols = d.symbols; paint(); }
      } catch (err) {
        if (setStatus) setStatus(`watchlist remove failed: ${err.message}`, true);
      }
      return;
    }
    const row = e.target.closest('[data-wl]');
    if (row && onPick) onPick(row.dataset.wl);
  });

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('[data-wl]');
    if (row && onPick) { e.preventDefault(); onPick(row.dataset.wl); }
  });

  // ── Drag-and-drop reorder ─────────────────────────────────────────────────
  function clearDropHints() {
    for (const r of body.querySelectorAll('.wl-row')) {
      r.classList.remove('dragging', 'drop-above', 'drop-below');
    }
  }

  if (canWrite) {
    body.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.wl-row');
      if (!row) return;
      dragSym = row.dataset.wl;
      row.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragSym);
      }
    });

    body.addEventListener('dragover', (e) => {
      if (!dragSym) return;
      const row = e.target.closest('.wl-row');
      if (!row || row.dataset.wl === dragSym) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const rect = row.getBoundingClientRect();
      const above = e.clientY < rect.top + rect.height / 2;
      for (const r of body.querySelectorAll('.wl-row')) {
        if (r !== row) r.classList.remove('drop-above', 'drop-below');
      }
      row.classList.toggle('drop-above', above);
      row.classList.toggle('drop-below', !above);
    });

    body.addEventListener('dragleave', (e) => {
      const row = e.target.closest('.wl-row');
      if (row && !row.contains(e.relatedTarget)) {
        row.classList.remove('drop-above', 'drop-below');
      }
    });

    body.addEventListener('drop', async (e) => {
      if (!dragSym) return;
      e.preventDefault();
      const row = e.target.closest('.wl-row');
      const src = dragSym;
      dragSym = null;
      if (!row || row.dataset.wl === src) { clearDropHints(); return; }
      const target = row.dataset.wl;
      const above = row.classList.contains('drop-above');
      clearDropHints();

      const next = symbols.filter(s => s !== src);
      let idx = next.indexOf(target);
      if (idx < 0) return;
      if (!above) idx += 1;
      next.splice(idx, 0, src);
      if (sameList(next, symbols)) return;

      symbols = next;
      rebuild();
      try {
        const d = await postJSON('/api/watchlist', { action: 'reorder', symbols: next });
        if (d && Array.isArray(d.symbols)) { symbols = d.symbols; paint(); }
      } catch (err) {
        if (setStatus) setStatus(`watchlist reorder failed: ${err.message}`, true);
        refresh();
      }
    });

    body.addEventListener('dragend', () => {
      dragSym = null;
      clearDropHints();
    });
  }

  function setActive(sym) {
    if (sym === active) return;
    active = sym || '';
    for (const [s, r] of rowEls) r.classList.toggle('on', s === active);
    renderDetail();
  }

  refresh();
  return { setActive, refresh };
}
