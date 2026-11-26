// Boot and wiring for the /chart page: build the chart, read the URL, load candles,
// switch timeframes. Everything else lives in api.js / format.js / panes.js.

import { getJSON } from './api.js';
import { priceDecimals } from './format.js';
import { buildChart, volumeData } from './panes.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TFS = [{ label: '1h', tf: '1H' }, { label: '4h', tf: '4H' }, { label: 'D', tf: '1D' }];
const FALLBACK_SYMBOL = 'SOL-USDT-SWAP';
const BARS = 500;

/** Page state. Later tasks hang their own series and tools off this object. */
export const state = { chart: null, price: null, panes: null, cfg: {}, symbol: '', tf: '' };

function setStatus(msg, isErr = false) {
  const el = $('#status');
  el.textContent = msg || '';
  el.classList.toggle('err', isErr);
}

/** Active timeframe button, header line and the linkable URL — all from `state`. */
function syncUi() {
  $('#tfs').innerHTML = TFS.map(t =>
    `<button data-tf="${t.tf}"${t.tf === state.tf ? ' class="on"' : ''}>${t.label}</button>`).join('');
  const ex = String(state.cfg.exchange || '').toUpperCase();
  $('#hdr').textContent = [state.symbol, state.tf, ex].filter(Boolean).join(' · ');
  if ($('#symbol').value !== state.symbol) $('#symbol').value = state.symbol;
  const q = new URLSearchParams({ symbol: state.symbol, tf: state.tf });
  history.replaceState(null, '', `${location.pathname}?${q}`);
}

/** Symbol suggestions: watches first, then aliases (both sides) and journal history. */
function symbolSuggestions(cfg) {
  const syms = [...new Set([
    ...(cfg.watches || []).map(w => w.symbol),
    ...Object.keys(cfg.aliases || {}),
    ...Object.values(cfg.aliases || {}),
    ...(cfg.db_symbols || []),
  ])].filter(Boolean);
  return syms.length ? syms : [FALLBACK_SYMBOL];
}

async function loadChart(symbol, tf, { fit = true } = {}) {
  state.symbol = symbol;
  state.tf = tf;
  syncUi();
  // `fit` = a manual load. Pass false to keep the viewer's zoom/pan on a refresh.
  if (fit) setStatus('loading…');
  try {
    const d = await getJSON(`/api/chart?symbol=${encodeURIComponent(symbol)}`
      + `&tf=${encodeURIComponent(tf)}&bars=${BARS}`);
    // /api/chart gives candle `time` in epoch SECONDS, which is what Lightweight
    // Charts wants — nothing is divided here.
    state.price.setData(d.candles);
    // Indicator arrays start later than the candles (warm-up is dropped server-side)
    // and may be absent on a short backfill: an empty series is fine, a throw is not.
    const ind = d.indicators || {};
    state.volume.setData(volumeData(d.candles));
    state.volMa.setData(ind.vol_sma20 || []);
    state.rsi.setData(ind.rsi14 || []);
    state.rsiMa.setData(ind.rsi_sma14 || []);
    const last = d.candles.length ? d.candles[d.candles.length - 1].close : 0;
    const p = priceDecimals(last);
    state.price.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 10 ** -p } });
    if (fit) state.chart.timeScale().fitContent();
    // The server resolves aliases (SOL → SOL-USDT-SWAP); show what it charted.
    if (d.symbol && d.symbol !== state.symbol) { state.symbol = d.symbol; syncUi(); }
    setStatus('');
  } catch (e) {
    for (const s of [state.price, state.volume, state.volMa, state.rsi, state.rsiMa]) s.setData([]);
    setStatus(`chart unavailable: ${e.message}`, true);
  }
}
state.loadChart = loadChart;

export async function boot() {
  Object.assign(state, buildChart($('#chart')));

  try {
    state.cfg = await getJSON('/api/config');
  } catch (e) {
    setStatus(`config unavailable: ${e.message}`, true);
  }
  const syms = symbolSuggestions(state.cfg);
  $('#symbol-list').innerHTML = syms.map(s => `<option value="${esc(s)}">`).join('');

  $('#tfs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tf]');
    if (b && b.dataset.tf !== state.tf) loadChart(state.symbol, b.dataset.tf);
  });
  const go = () => {
    const s = $('#symbol').value.trim().toUpperCase();
    if (s) loadChart(s, state.tf);
  };
  $('#symbol').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  $('#symbol').addEventListener('change', go);

  // A chart is linkable: ?symbol=&tf= wins, else the first watch.
  const q = new URLSearchParams(location.search);
  const watch = (state.cfg.watches || [])[0] || {};
  await loadChart((q.get('symbol') || '').trim().toUpperCase() || watch.symbol || syms[0],
                  q.get('tf') || watch.tf || TFS[0].tf);
}

boot();
