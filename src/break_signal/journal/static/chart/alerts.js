// TradingView-style Price Alerts on /chart:
// - Floating `+` button tracking the cursor along the right price axis
// - Click `+` to open a quick Add Alert popover pre-filled with that exact price
// - Active alerts for the current symbol render as dashed amber price lines
// - Compact Alerts list in the right sidebar (toggle / delete / click symbol)
// - Toast banner when a previously armed alert fires

import { getJSON, postJSON } from './api.js';
import { priceDecimals, fmt } from './format.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ALERT_COLOR = '#f59e0b';

export function attachAlerts({
  chart, price, chartEl, plusEl, popEl, listEl, toastEl, addBtnEl,
  canWrite = false, getSymbol, getLastPrice, onPickSymbol, setStatus,
}) {
  let allAlerts = [];
  let priceLines = [];
  let armedIds = new Set();
  let hoverPrice = null;
  let hoverY = null;
  let overPlus = false;
  let toastTimer = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 6000);
  }

  function clearLines() {
    for (const ln of priceLines) {
      try { price.removePriceLine(ln); } catch { /* already removed */ }
    }
    priceLines = [];
  }

  function syncLines() {
    clearLines();
    const sym = (getSymbol && getSymbol()) || '';
    if (!sym) return;
    const LC = window.LightweightCharts;
    const dashed = LC && LC.LineStyle ? LC.LineStyle.Dashed : 2;
    for (const a of allAlerts) {
      if (!a.active || a.symbol !== sym) continue;
      const p = Number(a.price);
      if (!Number.isFinite(p)) continue;
      const note = a.note ? ` · ${a.note}` : '';
      const ln = price.createPriceLine({
        price: p,
        color: ALERT_COLOR,
        lineWidth: 1,
        lineStyle: dashed,
        axisLabelVisible: true,
        title: `🔔 ${a.op} ${fmt(p, priceDecimals(p))}${note}`,
      });
      priceLines.push(ln);
    }
    renderList();
  }

  function renderList() {
    if (!listEl) return;
    const sym = (getSymbol && getSymbol()) || '';
    // Show current symbol's alerts first, then other symbols
    const sorted = [...allAlerts].sort((a, b) => {
      const sa = a.symbol === sym ? 0 : 1;
      const sb = b.symbol === sym ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return (b.active ? 1 : 0) - (a.active ? 1 : 0) || b.id - a.id;
    });
    if (!sorted.length) {
      const msg = canWrite ? 'No alerts — hover price axis &amp; click +' : 'No alerts';
      listEl.innerHTML = `<div class="al-empty muted">${msg}</div>`;
      return;
    }
    listEl.innerHTML = sorted.map(a => {
      const p = Number(a.price);
      const pTxt = fmt(p, priceDecimals(p));
      const status = a.active
        ? '<span class="up">armed</span>'
        : (a.triggered_ts ? '<span class="muted">fired</span>' : '<span class="muted">off</span>');
      const note = a.note ? `<div class="al-note muted">${esc(a.note)}</div>` : '';
      const acts = canWrite ? `
        <button class="al-btn" data-al-toggle="${a.id}" data-al-active="${a.active ? 0 : 1}" title="${a.active ? 'Disable' : 'Arm'}">${a.active ? '⏸' : '▶'}</button>
        <button class="al-btn" data-al-rm="${a.id}" title="Delete alert">✕</button>` : '';
      const curCls = a.symbol === sym ? ' cur' : '';
      return `<div class="al-row${curCls}">
        <div class="al-main" data-al-sym="${esc(a.symbol)}" title="Chart ${esc(a.symbol)}">
          <div class="al-top"><span class="al-sym">${esc(a.symbol.replace(/-USDT-SWAP$/, ''))}</span>
            <span class="al-cond">${esc(a.op)} ${pTxt}</span> ${status}</div>${note}
        </div>
        <div class="al-acts">${acts}</div>
      </div>`;
    }).join('');
  }

  function applyAlerts(alerts) {
    const next = Array.isArray(alerts) ? alerts : [];
    // Notify if a previously armed alert just fired
    for (const a of next) {
      if (!a.active && a.triggered_ts && armedIds.has(a.id)) {
        const p = Number(a.price);
        showToast(`🔔 Alert fired: ${a.symbol} ${a.op} ${fmt(p, priceDecimals(p))}${a.note ? ` — ${a.note}` : ''}`);
      }
    }
    armedIds = new Set(next.filter(a => a.active).map(a => a.id));
    allAlerts = next;
    syncLines();
  }

  async function refresh() {
    try {
      const d = await getJSON('/api/watchlist');
      applyAlerts(d.alerts || []);
    } catch { /* transient poll hiccup */ }
  }

  // ── Floating `+` button on the right price axis ───────────────────────────
  function hidePlus() {
    if (plusEl && !overPlus) plusEl.style.display = 'none';
  }

  function inPricePane(y) {
    const pane = (chart.panes() || [])[0];
    const h = pane && typeof pane.getHeight === 'function' ? pane.getHeight() : null;
    return y >= 4 && (h === null || y <= h - 4);
  }

  if (canWrite && plusEl && chartEl) {
    plusEl.addEventListener('pointerenter', () => { overPlus = true; });
    plusEl.addEventListener('pointerleave', () => { overPlus = false; });

    chartEl.addEventListener('pointermove', (e) => {
      if (popEl && popEl.classList.contains('open')) return;
      const r = chartEl.getBoundingClientRect();
      const y = e.clientY - r.top;
      if (!inPricePane(y)) { hidePlus(); return; }
      const p = price.coordinateToPrice(y);
      if (p === null || !Number.isFinite(p)) { hidePlus(); return; }
      hoverPrice = p;
      hoverY = y;
      const scaleW = price.priceScale?.()?.width?.() || 60;
      plusEl.style.right = `${Math.round(scaleW) + 4}px`;
      plusEl.style.top = `${Math.round(y - 11)}px`;
      plusEl.style.display = 'grid';
      const sym = (getSymbol && getSymbol()) || '';
      plusEl.title = `Add alert on ${sym} at ${fmt(p, priceDecimals(p))}`;
    });

    chartEl.addEventListener('pointerleave', () => {
      overPlus = false;
      if (plusEl) plusEl.style.display = 'none';
    });

    plusEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    plusEl.addEventListener('click', (e) => {
      e.stopPropagation();
      openPopover(hoverPrice, hoverY);
    });
  }

  // ── Add Alert popover ─────────────────────────────────────────────────────
  function closePopover() {
    if (popEl) popEl.classList.remove('open');
  }

  function openPopover(targetPrice, yPos) {
    if (!canWrite || !popEl) return;
    const sym = (getSymbol && getSymbol()) || '';
    const last = getLastPrice ? getLastPrice() : null;
    const p = Number.isFinite(targetPrice) ? targetPrice : (Number.isFinite(last) ? last : 0);
    const dec = priceDecimals(p || last || 1);
    const op = Number.isFinite(last) && p < last ? '<=' : '>=';

    popEl.innerHTML = `
      <div class="ap-head"><span>🔔 Add alert · ${esc(sym)}</span><button type="button" class="ap-x" data-ap-close="1">✕</button></div>
      <form class="ap-form">
        <div class="ap-row">
          <select name="op">
            <option value="&gt;="${op === '>=' ? ' selected' : ''}>Crossing Up (≥)</option>
            <option value="&lt;="${op === '<=' ? ' selected' : ''}>Crossing Down (≤)</option>
          </select>
          <input name="price" type="number" step="any" required value="${p ? p.toFixed(dec) : ''}" placeholder="Price">
        </div>
        <input name="note" type="text" placeholder="Note (optional, e.g. resistance break)" autocomplete="off">
        <div class="ap-foot">
          <button type="button" class="ap-cancel" data-ap-close="1">Cancel</button>
          <button type="submit" class="ap-save">Create alert</button>
        </div>
      </form>`;

    const scaleW = price.priceScale?.()?.width?.() || 60;
    const top = Math.max(10, Math.min((chartEl.clientHeight || 400) - 165, (yPos || 80) - 20));
    popEl.style.right = `${Math.round(scaleW) + 32}px`;
    popEl.style.top = `${Math.round(top)}px`;
    popEl.classList.add('open');
    const noteIn = popEl.querySelector('input[name="note"]');
    if (noteIn) noteIn.focus();
  }

  if (popEl) {
    popEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    popEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-ap-close]')) closePopover();
    });
    popEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closePopover(); }
    });
    popEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sym = (getSymbol && getSymbol()) || '';
      const fd = new FormData(e.target);
      const op = String(fd.get('op') || '>=');
      const val = parseFloat(String(fd.get('price') || ''));
      const note = String(fd.get('note') || '').trim();
      if (!sym || !Number.isFinite(val)) return;
      try {
        const d = await postJSON('/api/alerts', { action: 'add', symbol: sym, op, price: val, note });
        if (d && d.alerts) applyAlerts(d.alerts);
        else await refresh();
        closePopover();
        showToast(`🔔 Alert set: ${sym} ${op} ${fmt(val, priceDecimals(val))}`);
      } catch (err) {
        if (setStatus) setStatus(`alert failed: ${err.message}`, true);
      }
    });
  }

  if (addBtnEl) {
    if (!canWrite) addBtnEl.style.display = 'none';
    addBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      openPopover(getLastPrice ? getLastPrice() : null, 60);
    });
  }

  document.addEventListener('click', (e) => {
    if (popEl && popEl.classList.contains('open') && !popEl.contains(e.target) && e.target !== plusEl && e.target !== addBtnEl) {
      closePopover();
    }
  });

  if (listEl) {
    listEl.addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-al-rm]');
      if (rm) {
        try {
          const d = await postJSON('/api/alerts', { action: 'remove', id: Number(rm.dataset.alRm) });
          if (d && d.alerts) applyAlerts(d.alerts);
        } catch (err) { if (setStatus) setStatus(`alert remove failed: ${err.message}`, true); }
        return;
      }
      const tg = e.target.closest('[data-al-toggle]');
      if (tg) {
        try {
          const d = await postJSON('/api/alerts', {
            action: 'toggle', id: Number(tg.dataset.alToggle), active: tg.dataset.alActive === '1',
          });
          if (d && d.alerts) applyAlerts(d.alerts);
        } catch (err) { if (setStatus) setStatus(`alert toggle failed: ${err.message}`, true); }
        return;
      }
      const row = e.target.closest('[data-al-sym]');
      if (row && onPickSymbol) onPickSymbol(row.dataset.alSym);
    });
  }

  return { refresh, applyAlerts, syncLines, openPopover };
}
