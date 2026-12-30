// Boot and wiring for the /chart page: build the chart, read the URL, load candles,
// switch timeframes. Everything else lives in api.js / format.js / panes.js.

import { getJSON } from './api.js';
import { priceDecimals, msToSec, fmt } from './format.js';
import { buildChart, volumeData, volumeBar } from './panes.js';
import { attachLegend } from './legend.js';
import { DrawingStore } from './drawings.js';
import { attachToolbar } from './toolbar.js';
import { attachWatchlist } from './watchlist.js';
import { attachAlerts } from './alerts.js';
import { levelsHtml } from './levels.js';
import { TextNote } from './primitives/text.js';
import { Callout } from './primitives/callout.js';
import { STICKERS } from './primitives/sticker.js';
import { Measure } from './primitives/measure.js';
import { History } from './history.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TFS = [{ label: '1h', tf: '1H' }, { label: '4h', tf: '4H' }, { label: 'D', tf: '1D' }];
const FALLBACK_SYMBOL = 'SOL-USDT-SWAP';
const BARS = 500;

/** Page state. Later tasks hang their own series and tools off this object. */
export const state = { chart: null, price: null, panes: null, cfg: {}, symbol: '', tf: '',
                       lineSeries: [], markers: null, legend: null,
                       drawings: null, toolbar: null, drawTools: null, watchlist: null, alerts: null,
                       magnet: false, candleByTime: null, drawingsHidden: false,
                       macdSeries: null, lastInd: null,
                       keepDrawing: false, locked: false, history: null,
                       candles: null, lastCandleTime: null };

const MACD_LINE = '#a78bfa';
const MACD_SIGNAL = '#e9c46a';

const RES = '#e9c46a';
const SUP = '#4cc9f0';
const UP = '#2a9d8f';
const DN = '#e76f51';
const ACCENT = '#a78bfa';

/** Drop the previous load's engine lines (one two-point series each). */
function clearLines() {
  for (const s of state.lineSeries) state.chart.removeSeries(s);
  state.lineSeries = [];
}

/** Engine support/resistance trendlines from the snapshot. anchor_ts / last_ts are ms. */
function drawLines(snapshot) {
  clearLines();
  const LC = window.LightweightCharts;
  for (const ln of (snapshot && snapshot.lines) || []) {
    const s = state.chart.addSeries(LC.LineSeries, {
      color: ln.side === 'resistance' ? RES : SUP, lineWidth: 1,
      lastValueVisible: false, priceLineVisible: false,
    }, 0);
    s.setData([{ time: msToSec(ln.anchor_ts), value: ln.anchor_value },
               { time: msToSec(ln.last_ts), value: ln.value }]);
    state.lineSeries.push(s);
  }
}

/** Stored breakout signals and journaled trades as markers. All *_ts fields are ms. */
function buildMarkers(signals, trades) {
  const markers = [];
  for (const s of signals || []) {
    const up = s.event === 'break_up';
    // Match the Pine indicator's break glyph: a direction arrow carrying the
    // touch count ("4T"), not the internal id — that is what the screenshot shows.
    const text = s.touches != null ? `${s.touches}T` : 'BRK';
    markers.push({ time: msToSec(s.candle_ts), position: up ? 'belowBar' : 'aboveBar',
      color: up ? UP : DN, shape: up ? 'arrowUp' : 'arrowDown', text });
  }
  for (const t of trades || []) {
    if (t.opened_ts) markers.push({ time: msToSec(t.opened_ts), position: 'belowBar',
      color: ACCENT, shape: 'circle', text: `#${t.id} ${t.direction}` });
    // null R (stop moved past entry, or no initial SL) is unknown, not a loss:
    // mark it neutral so it is not read as a red losing trade.
    if (t.closed_ts) markers.push({ time: msToSec(t.closed_ts), position: 'aboveBar',
      color: t.r_multiple == null ? ACCENT : (t.r_multiple >= 0 ? UP : DN),
      shape: 'square', text: `#${t.id} ${fmt(t.r_multiple)}R` });
  }
  return markers.sort((a, b) => a.time - b.time);
}

/** With magnet on, pull an anchor's price to the nearest O/H/L/C of the bar it
 *  sits on — a drawing clicks onto the candle, as TradingView's magnet does. */
function snapToOHLC(pt) {
  if (!pt || !state.magnet || !state.candleByTime) return pt;
  const c = state.candleByTime.get(msToSec(pt.ts));
  if (!c) return pt;
  let best = pt.price;
  let bestD = Infinity;
  for (const v of [c.open, c.high, c.low, c.close]) {
    const d = Math.abs(v - pt.price);
    if (d < bestD) { bestD = d; best = v; }
  }
  return { ts: pt.ts, price: best };
}

/** Histogram points coloured by sign, from the server's macd_hist series. */
function macdHistData(ind) {
  return (ind.macd_hist || []).map(h => ({ time: h.time, value: h.value, color: h.value >= 0 ? UP : DN }));
}

/** Push the latest indicators into the MACD series, if the study is on. */
function applyMacd() {
  const m = state.macdSeries;
  const ind = state.lastInd || {};
  if (!m) return;
  m.line.setData(ind.macd || []);
  m.signal.setData(ind.macd_signal || []);
  m.hist.setData(macdHistData(ind));
}

/** MACD lives in a 4th pane that is created on enable and removed on disable:
 *  v5 cannot collapse a rendered pane back to nothing, but it *does* drop a pane
 *  once its last series is removed, so add/remove is the only clean toggle. */
function toggleMacd(on) {
  const LC = window.LightweightCharts;
  if (on) {
    if (state.macdSeries) return;
    const pane = state.chart.addPane();
    const idx = pane.paneIndex();
    const opts = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false };
    const hist = state.chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, idx);
    const line = state.chart.addSeries(LC.LineSeries, { color: MACD_LINE, ...opts }, idx);
    const signal = state.chart.addSeries(LC.LineSeries, { color: MACD_SIGNAL, ...opts }, idx);
    pane.setStretchFactor(1.1);
    state.macdSeries = { pane, hist, line, signal };
    applyMacd();
  } else {
    const m = state.macdSeries;
    if (!m) return;
    for (const s of [m.hist, m.line, m.signal]) state.chart.removeSeries(s);
    state.macdSeries = null;   // the now-empty pane is dropped by the library
  }
}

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

/** Stored drawings for the instrument just charted.
 *
 * Separate try/catch: a drawings failure (no token, a 400) must report itself
 * without blanking the candles that already loaded fine.
 */
async function loadDrawings(symbol, tf) {
  try {
    await state.drawings.load(symbol, tf);
  } catch (e) {
    setStatus(`drawings unavailable: ${e.message}`, true);
  }
}

const SWATCHES = [
  '#2962ff', '#2a9d8f', '#e76f51', '#e9c46a', '#4cc9f0',
  '#a78bfa', '#f4a261', '#f472b6', '#8b91a0', '#d7dae0',
];
const WIDTHS = [1, 2, 3];
const FILL_KINDS = new Set([
  'rect', 'channel', 'gannbox', 'datepricerange', 'pricerange',
  'longpos', 'shortpos', 'ellipse', 'triangle', 'highlighter',
  'fibchannel', 'xabcd', 'headshoulders', 'daterange', 'forecast',
  'circle', 'arc', 'rotatedrect',
]);
const AUTO_COLOR_KINDS = new Set(['datepricerange', 'pricerange', 'forecast']);
const OPACITIES = [
  { label: '0%', val: 0 },
  { label: '12%', val: 0.12 },
  { label: '25%', val: 0.25 },
  { label: '40%', val: 0.4 },
];
const TOOL_STYLE_KEY = 'chart_tool_styles_v1';

function loadToolStyles() {
  try {
    const raw = JSON.parse(localStorage.getItem(TOOL_STYLE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function saveToolStyles(map) {
  try { localStorage.setItem(TOOL_STYLE_KEY, JSON.stringify(map)); } catch { /* private mode */ }
}

const toolStyles = loadToolStyles();

function toolDefaultStyle(kind) {
  const s = toolStyles[kind];
  if (!s || typeof s !== 'object') return {};
  const out = {};
  if (s.color) out.color = s.color;
  if (Number.isFinite(s.width)) out.width = s.width;
  if (Number.isFinite(s.fillAlpha)) out.fillAlpha = s.fillAlpha;
  if (s.icon) out.icon = s.icon;
  return out;
}

function setToolDefaultStyle(kind, patch) {
  const cur = { ...(toolStyles[kind] || {}), ...patch };
  if (patch.color === null) delete cur.color;
  toolStyles[kind] = cur;
  saveToolStyles(toolStyles);
}

/** The colour / width / fill-opacity picker.
 *
 * Shows in two modes when writes are on:
 *  1. Selected-object mode: a saved drawing is selected → edits that drawing.
 *  2. Tool-default mode: a storable drawing tool is active → sets that tool's
 *     remembered default style for new drawings (stored in localStorage).
 */
function syncPicker() {
  const el = $('#style');
  const store = state.drawings;
  if (!store || store.readOnly) { el.classList.remove('show'); return; }
  const sel = store.selected && store.selected.id != null ? store.selected : null;
  const activeTool = state.toolbar ? state.toolbar.active() : 'cursor';
  const toolMode = !sel && activeTool && activeTool !== 'cursor' && activeTool !== 'measure' && activeTool !== 'zoom';
  const show = !!sel || toolMode;
  el.classList.toggle('show', show);
  if (!show) return;

  const kind = sel ? sel.kind : activeTool;
  const def = toolDefaultStyle(kind);
  const rawColor = sel ? (sel.style.color || null) : (def.color || null);
  const isAutoKind = AUTO_COLOR_KINDS.has(kind);
  const curColor = (sel ? sel.color() : (def.color || (isAutoKind ? '#2962ff' : '#a78bfa'))).toLowerCase();
  const curWidth = sel ? sel.lineWidth() : (def.width || 2);
  const isCustomColor = !!rawColor && !SWATCHES.includes(rawColor.toLowerCase());
  const isAutoRange = isAutoKind && !rawColor;

  const parts = [];
  parts.push(`<span class="st-lbl">${esc(sel ? kind : `${kind} default`)}</span>`);
  if (kind === 'sticker') {
    const curIcon = sel ? sel.icon() : (def.icon || STICKERS[0]);
    parts.push(STICKERS.map(ic =>
      `<button class="stk${ic === curIcon ? ' on' : ''}" data-icon="${esc(ic)}" title="sticker">${esc(ic)}</button>`).join(''));
    parts.push('<span class="st-sep"></span>');
    parts.push(WIDTHS.map(n =>
      `<button class="wd${n === curWidth ? ' on' : ''}" data-width="${n}" title="size ${n}"><i style="height:${n}px"></i></button>`).join(''));
    el.innerHTML = parts.join('');
    return;
  }
  if (isAutoKind) {
    parts.push(`<button class="auto-btn${isAutoRange ? ' on' : ''}" data-auto-color="1" title="Auto colour (blue up / red down)">Auto</button>`);
  }
  parts.push(SWATCHES.map(c =>
    `<button class="sw${rawColor && c === rawColor.toLowerCase() ? ' on' : (!rawColor && !isAutoKind && c === curColor ? ' on' : '')}" data-color="${c}" style="background:${c}" title="${c}"></button>`).join(''));
  parts.push(`<label class="sw-custom${isCustomColor ? ' on' : ''}" title="Custom colour"${isCustomColor ? ` style="background:${esc(rawColor)}"` : ''}><input type="color" id="style-color" value="${esc(curColor)}"></label>`);
  parts.push('<span class="st-sep"></span>');
  parts.push(WIDTHS.map(n =>
    `<button class="wd${n === curWidth ? ' on' : ''}" data-width="${n}" title="width ${n}"><i style="height:${n}px"></i></button>`).join(''));
  if (FILL_KINDS.has(kind)) {
    const defAlpha = kind === 'gannbox' ? 0.06 : (kind === 'channel' ? 0.10 : (kind === 'highlighter' ? 0.35 : (kind === 'longpos' || kind === 'shortpos' ? 0.22 : (isAutoKind ? 0.16 : 0.12))));
    const curAlpha = sel ? sel.fillAlpha(defAlpha) : (Number.isFinite(def.fillAlpha) ? def.fillAlpha : defAlpha);
    parts.push('<span class="st-sep"></span>');
    parts.push(OPACITIES.map(o =>
      `<button class="op${Math.abs(o.val - curAlpha) < 0.03 ? ' on' : ''}" data-alpha="${o.val}" title="fill opacity ${o.label}">${o.label}</button>`).join(''));
  }
  el.innerHTML = parts.join('');
}

/** Enable the undo / redo buttons only when there is something to replay. */
function syncHist() {
  const h = state.history;
  const ro = !state.drawings || state.drawings.readOnly;
  const u = $('#tool-undo');
  const r = $('#tool-redo');
  if (u) u.disabled = ro || !h || !h.canUndo();
  if (r) r.disabled = ro || !h || !h.canRedo();
}

function attachStylePicker() {
  const el = $('#style');
  let liveBefore = null;

  async function applyStylePatch(patch) {
    const sel = state.drawings.selected;
    if (sel && sel.id != null) {
      const before = liveBefore || { ...sel.style };
      liveBefore = null;
      try {
        await state.drawings.update(sel.id, null, patch);
        if (state.history) {
          state.history.record({ type: 'update', id: sel.id,
                                 before: { style: before }, after: { style: { ...sel.style } } });
          syncHist();
        }
      } catch (err) {
        setStatus(`style not saved: ${err.message}`, true);
      }
      syncPicker();
      return;
    }
    const activeTool = state.toolbar ? state.toolbar.active() : 'cursor';
    if (activeTool && activeTool !== 'cursor' && activeTool !== 'measure' && activeTool !== 'zoom') {
      setToolDefaultStyle(activeTool, patch);
      syncPicker();
    }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.icon) { applyStylePatch({ icon: b.dataset.icon }); return; }
    if (b.dataset.autoColor) { applyStylePatch({ color: null }); return; }
    if (b.dataset.color) { applyStylePatch({ color: b.dataset.color }); return; }
    if (b.dataset.width) { applyStylePatch({ width: Number(b.dataset.width) }); return; }
    if (b.dataset.alpha != null) { applyStylePatch({ fillAlpha: Number(b.dataset.alpha) }); return; }
  });

  // Live preview while dragging the native colour wheel (no POST per frame)
  el.addEventListener('input', (e) => {
    const inp = e.target.closest('input[type="color"]');
    if (!inp) return;
    const sel = state.drawings.selected;
    if (sel && sel.id != null) {
      if (!liveBefore) liveBefore = { ...sel.style };
      sel.style = { ...sel.style, color: inp.value };
      sel.requestUpdate();
    }
  });

  // Commit the chosen custom colour once the picker closes / settles
  el.addEventListener('change', (e) => {
    const inp = e.target.closest('input[type="color"]');
    if (!inp) return;
    applyStylePatch({ color: inp.value });
  });
}

/** The drawing pointer state machine over the price pane.
 *
 * With a tool chosen, the first press starts a draft the pointer previews, and
 * the release after a drag — or the next press, for a click-click — commits it
 * and hands the rail back to `cursor`. With `cursor`, a press selects what is
 * under it and drags either one handle or the whole object; the write happens
 * once, on release, never per mouse-move. `Delete` removes the selection.
 *
 * Returns `{setTool}` for the rail to call; the rail is the only thing that
 * changes the active tool.
 */
function attachDrawTools(el) {
  const store = state.drawings;
  const zoomBox = $('#zoom-box');
  let tool = 'cursor';
  let draft = null;     // {prim, from, placed, mode, lastPx} while a new drawing is being placed
  let drag = null;      // {prim, handle, last, before} while one is being moved
  let zoomDrag = null;  // {x0, y0, x1, y1} while dragging a Zoom In box
  let ruler = null;     // the finished Measure on screen, if any: transient, never saved

  const fail = (e) => setStatus(`drawing not saved: ${e.message}`, true);
  const anchorsOf = (p) => JSON.stringify(p.toJSON().points);
  const rec = (cmd) => { if (state.history) { state.history.record(cmd); syncHist(); } };

  /** Pointer position in the chart's own pixel space: #chart has no padding, so
   *  the container's top-left is the price pane's origin. */
  function at(e) {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Drawings belong to the price pane only; ignore presses in volume or RSI. */
  function inPricePane(y) {
    const pane = (state.chart.panes() || [])[0];
    const h = pane && typeof pane.getHeight === 'function' ? pane.getHeight() : null;
    return h === null || y <= h;
  }

  /** Freeze the chart's own pan/zoom while the pointer is drawing or dragging,
   *  so it moves the drawing and not the viewport. */
  function setInteractive(on) {
    state.chart.applyOptions({ handleScroll: on, handleScale: on });
  }

  /** A Measure rides the series directly; everything else belongs to the store. */
  function release(prim) {
    if (prim instanceof Measure) state.price.detachPrimitive(prim);
    else store.discard(prim);
  }

  function dropRuler() {
    if (ruler) release(ruler);
    ruler = null;
  }

  function clearZoomBox() {
    zoomDrag = null;
    if (zoomBox) zoomBox.style.display = 'none';
  }

  function cancelDraft() {
    if (draft) release(draft.prim);
    draft = null;
    clearZoomBox();
  }

  async function commitDraft() {
    const d = draft;
    draft = null;
    // Keep-drawing on: stay on the tool so the next press starts another of the
    // same kind (TradingView's "stay in drawing mode"); off: fall back to cursor.
    if (!state.keepDrawing) state.toolbar.set('cursor');
    if (!d) return;
    if (d.prim instanceof Measure) { ruler = d.prim; return; }
    try {
      await store.commit(d.prim);
      if (d.prim.id != null) {
        const j = d.prim.toJSON();
        rec({ type: 'add', id: d.prim.id, kind: d.prim.kind, points: j.points, style: j.style });
      }
    } catch (e) {
      fail(e);
    }
  }

  /** Finish an active polyline (path) by dropping the live preview tail if duplicate. */
  function finishPolyline() {
    if (!draft || draft.mode !== 'polyline') return;
    const pts = draft.prim.points;
    if (pts.length > 2) {
      const a = pts[pts.length - 1];
      const b = pts[pts.length - 2];
      if (a.ts === b.ts && a.price === b.price) pts.pop();
    }
    if (pts.length < 2) { cancelDraft(); return; }
    draft.prim.updateAllViews();
    draft.prim.requestUpdate();
    commitDraft();
  }

  /** Carry every anchor the pointer has not fixed yet to `pt` — the live preview. */
  function preview(pt) {
    if (!draft) return;
    if (draft.mode === 'polyline') {
      draft.prim.movePoint(draft.prim.points.length - 1, pt);
      return;
    }
    for (let i = draft.placed; i < draft.prim.points.length; i++) draft.prim.movePoint(i, pt);
  }

  /** A press — or the release of a press-drag — with a tool chosen: fix the next
   *  anchor where the pointer is, and commit once the kind has all of them. */
  function place(p) {
    // The ruler is the one tool that never writes, so it works read-only too.
    if (store.readOnly && tool !== 'measure') return;
    const pt = snapToOHLC(store.pointAt(p.x, p.y));
    if (!pt) return;                       // off scale: this press places nothing
    if (!draft) {
      const rule = tool === 'measure';
      const freehand = !rule && store.isFreehand(tool);
      const polyline = !rule && store.isPolyline(tool);
      const need = rule ? Measure.POINTS : store.anchors(tool);
      if (!need) return;
      let style = toolDefaultStyle(tool);
      if (tool === 'text') {
        const text = TextNote.ask();
        if (!text) return;                 // cancelled: the tool stays armed
        style = { ...style, text };
      } else if (tool === 'callout') {
        const text = Callout.ask();
        if (!text) return;
        style = { ...style, text };
      }
      if (!Object.keys(style).length) style = undefined;
      const pts = Array.from({ length: need }, () => ({ ...pt }));
      let prim;
      if (rule) {
        prim = new Measure({ points: pts, getCandles: () => state.candles });
        state.price.attachPrimitive(prim);
      } else {
        prim = store.draft(tool, pts, style);
      }
      const mode = freehand ? 'freehand' : (polyline ? 'polyline' : 'fixed');
      draft = { prim, from: p, placed: 0, mode, lastPx: p };
      if (mode === 'freehand') {
        draft.placed = 1;
        return;
      }
      if (mode === 'polyline') {
        draft.placed = 1;
        return;
      }
    } else if (draft.mode === 'polyline') {
      // Fix the current preview vertex and append a new live preview tip
      draft.prim.movePoint(draft.prim.points.length - 1, pt);
      if (draft.prim.points.length < 400) {
        draft.prim.points.push({ ...pt });
        draft.prim.updateAllViews();
        draft.prim.requestUpdate();
      }
      draft.placed = draft.prim.points.length - 1;
      draft.from = p;
      return;
    }
    preview(pt);
    draft.placed += 1;
    draft.from = p;
    if (draft.placed >= draft.prim.points.length) commitDraft();
  }

  async function endDrag() {
    const d = drag;
    drag = null;
    setInteractive(tool === 'cursor');
    if (!d || d.prim.id == null || anchorsOf(d.prim) === d.before) return;
    try {
      await store.update(d.prim.id);
      rec({ type: 'update', id: d.prim.id,
            before: { points: JSON.parse(d.before) }, after: { points: d.prim.toJSON().points } });
    } catch (e) {
      fail(e);
    }
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dropRuler();                           // the next click clears a measure readout
    const p = at(e);
    if (!inPricePane(p.y)) return;
    if (tool === 'zoom') {
      zoomDrag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      if (zoomBox) {
        zoomBox.style.left = `${p.x}px`;
        zoomBox.style.top = `${p.y}px`;
        zoomBox.style.width = '0px';
        zoomBox.style.height = '0px';
        zoomBox.style.display = 'block';
      }
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (tool !== 'cursor') { place(p); return; }
    if (state.locked) return;              // drawings locked: no selecting or dragging
    const hit = store.at(p.x, p.y);
    store.select(hit);
    syncPicker();
    if (!hit) return;                      // empty space: leave the pan to the chart
    if (store.readOnly) return;            // selectable, but never movable: a drag would write
    const last = store.pointAt(p.x, p.y);
    if (!last) return;
    drag = { prim: hit, handle: hit.hitHandle(p.x, p.y), last, before: anchorsOf(hit) };
    setInteractive(false);
    el.setPointerCapture(e.pointerId);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    e.preventDefault();
  });

  el.addEventListener('pointermove', (e) => {
    if (zoomDrag) {
      const p = at(e);
      zoomDrag.x1 = p.x; zoomDrag.y1 = p.y;
      if (zoomBox) {
        zoomBox.style.left = `${Math.min(zoomDrag.x0, p.x)}px`;
        zoomBox.style.top = `${Math.min(zoomDrag.y0, p.y)}px`;
        zoomBox.style.width = `${Math.abs(p.x - zoomDrag.x0)}px`;
        zoomBox.style.height = `${Math.abs(p.y - zoomDrag.y0)}px`;
      }
      return;
    }
    if (!draft && !drag) return;
    const p = at(e);
    if (draft && draft.mode === 'freehand') {
      if (Math.hypot(p.x - draft.lastPx.x, p.y - draft.lastPx.y) < 4) return;
      const pt = store.pointAt(p.x, p.y);   // freehand ignores magnet so curves stay smooth
      if (!pt) return;
      if (draft.prim.points.length < 400) {
        draft.prim.points.push(pt);
        draft.prim.updateAllViews();
        draft.prim.requestUpdate();
      }
      draft.lastPx = p;
      return;
    }
    const pt = snapToOHLC(store.pointAt(p.x, p.y));
    if (!pt) return;
    if (draft) { preview(pt); return; }
    if (drag.handle >= 0) drag.prim.movePoint(drag.handle, pt);
    else drag.prim.moveBy(pt.ts - drag.last.ts, pt.price - drag.last.price);
    drag.last = pt;
  });

  el.addEventListener('pointerup', (e) => {
    if (zoomDrag) {
      const z = zoomDrag;
      clearZoomBox();
      if (Math.abs(z.x1 - z.x0) > 12) {
        const scale = state.chart.timeScale();
        const l0 = scale.coordinateToLogical(Math.min(z.x0, z.x1));
        const l1 = scale.coordinateToLogical(Math.max(z.x0, z.x1));
        if (l0 !== null && l1 !== null && l1 > l0) {
          scale.setVisibleLogicalRange({ from: l0, to: l1 });
        }
        if (!state.keepDrawing) state.toolbar.set('cursor');
      }
      return;
    }
    if (drag) { endDrag(); return; }
    if (draft && draft.mode === 'freehand') {
      commitDraft();
      return;
    }
    // A press-drag-release fixes the next anchor in one gesture; a press that did
    // not travel leaves it to the following press, so a click-click also works.
    const p = at(e);
    if (draft && draft.mode === 'fixed' && Math.hypot(p.x - draft.from.x, p.y - draft.from.y) > 4) place(p);
  });
  el.addEventListener('dblclick', () => {
    if (draft && draft.mode === 'polyline') finishPolyline();
  });
  el.addEventListener('pointercancel', () => {
    if (drag) endDrag();
    if (zoomDrag) clearZoomBox();
  });

  // Shortcuts. Escape abandons a drawing in progress and returns to the cursor
  // (or, already there, just deselects); Enter finishes a polyline; Delete removes selection.
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
      e.preventDefault();
      if (state.history) state.history.undo().then(() => { syncPicker(); syncHist(); }, fail);
      return;
    }
    if ((e.ctrlKey || e.metaKey)
        && ((e.key === 'y' || e.key === 'Y') || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))) {
      e.preventDefault();
      if (state.history) state.history.redo().then(() => { syncPicker(); syncHist(); }, fail);
      return;
    }
    if (e.key === 'Enter' && draft && draft.mode === 'polyline') {
      e.preventDefault();
      finishPolyline();
      return;
    }
    if (e.key === 'Escape') {
      cancelDraft();
      dropRuler();
      state.toolbar.set('cursor');
      store.select(null);
      syncPicker();
      return;
    }
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (store.readOnly || state.locked) return;
    const sel = store.selected;
    if (!sel || sel.id == null) return;
    e.preventDefault();
    const j = sel.toJSON();
    const snap = { type: 'remove', id: sel.id, kind: sel.kind, points: j.points, style: j.style };
    store.remove(sel.id).then(() => { rec(snap); syncPicker(); }, fail);
  });

  function setTool(next) {
    dropRuler();
    cancelDraft();
    tool = next || 'cursor';
    if (tool !== 'cursor') store.select(null);
    el.style.cursor = tool === 'cursor' ? '' : (tool === 'zoom' ? 'zoom-in' : 'crosshair');
    setInteractive(tool === 'cursor');
    syncPicker();
  }

  return { setTool, dropRuler };
}

/** Bumped by every load. A response is applied only while it is still the newest
 *  one asked for: two quick timeframe clicks would otherwise let the older
 *  response paint its candles under the newer header — and, worse, leave
 *  `store.pointAt` converting pixels through that timeframe's time scale, so a
 *  trendline drawn in the gap would persist 1h-derived anchors against `4H`. */
let loadGen = 0;

async function loadChart(symbol, tf, { fit = true } = {}) {
  const mine = ++loadGen;
  state.symbol = symbol;
  state.tf = tf;
  syncUi();
  // A load is a new instrument (or reload): drawings undo/redo starts fresh.
  if (state.history) { state.history.reset(); syncHist(); }
  // A finished ruler measured the bars that are about to be replaced: its price
  // delta and bar count would be read off different data.
  if (state.drawTools) state.drawTools.dropRuler();
  // `fit` = a manual load. Pass false to keep the viewer's zoom/pan on a refresh.
  if (fit) setStatus('loading…');
  try {
    const d = await getJSON(`/api/chart?symbol=${encodeURIComponent(symbol)}`
      + `&tf=${encodeURIComponent(tf)}&bars=${BARS}`);
    if (mine !== loadGen) return;
    // /api/chart gives candle `time` in epoch SECONDS, which is what Lightweight
    // Charts wants — nothing is divided here.
    state.price.setData(d.candles);
    // Bar lookup for the magnet: candle time (epoch seconds) → the OHLC bar.
    state.candleByTime = new Map((d.candles || []).map(c => [c.time, c]));
    // The full list and the newest bar's time drive the live poll: it ticks that
    // bar in place and reloads once a newer one appears.
    state.candles = d.candles || [];
    state.lastCandleTime = state.candles.length ? state.candles[state.candles.length - 1].time : null;
    // Indicator arrays start later than the candles (warm-up is dropped server-side)
    // and may be absent on a short backfill: an empty series is fine, a throw is not.
    const ind = d.indicators || {};
    state.volume.setData(volumeData(d.candles));
    state.volMa.setData(ind.vol_sma20 || []);
    state.rsi.setData(ind.rsi14 || []);
    state.rsiMa.setData(ind.rsi_sma14 || []);
    // Optional studies (hidden until the Indicators menu turns them on).
    state.ema20.setData(ind.ema20 || []);
    state.ema50.setData(ind.ema50 || []);
    state.bbUpper.setData(ind.bb_upper || []);
    state.bbBasis.setData(ind.bb_basis || []);
    state.bbLower.setData(ind.bb_lower || []);
    // MACD (its own pane, only present when enabled) reads from the cached payload.
    state.lastInd = ind;
    applyMacd();
    const last = d.candles.length ? d.candles[d.candles.length - 1].close : 0;
    const p = priceDecimals(last);
    state.price.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 10 ** -p } });
    // Its own try/catch, like loadDrawings below: one malformed overlay line
    // must not blank the candles and indicators that already loaded fine.
    let warn = '';
    try {
      drawLines(d.snapshot);
    } catch (e) {
      warn = `engine lines unavailable: ${e.message}`;
    }
    // The support/resistance table reads the same snapshot lines, at the axis's
    // own precision; pure and safe, so no separate guard.
    $('#levels').innerHTML = levelsHtml(d.snapshot && d.snapshot.lines, p);
    // Drop the previous instrument's drawings before the new ones load, so no
    // drag can ever write one symbol's drawing onto another's row.
    state.drawings.detachAll();
    syncPicker();
    state.markers.setMarkers(buildMarkers(d.signals, d.trades));
    state.legend.setCandles(d.candles);
    // Badge: the engine params in the engine's own order, like the Pine badge.
    state.legend.setBadge(['BreakSignal', ...Object.values(d.params || {})].join(' '));
    if (fit) state.chart.timeScale().fitContent();
    // The server resolves aliases (SOL → SOL-USDT-SWAP); show what it charted.
    if (d.symbol && d.symbol !== state.symbol) { state.symbol = d.symbol; syncUi(); }
    if (state.watchlist) state.watchlist.setActive(state.symbol);
    if (state.alerts) state.alerts.syncLines();
    setStatus(warn, !!warn);
    // Last, and with the symbol the server charted: the drawings table is keyed
    // by the canonical symbol, not by whatever was typed.
    await loadDrawings(d.symbol || symbol, tf);
    // Honour the Hide toggle across a reload: loadDrawings just re-attached this
    // instrument's drawings, so re-detach them if the viewer had them hidden.
    if (state.drawingsHidden) state.drawings.detachAll();
    scheduleLive();   // start / reset the live-candle poll for this instrument
  } catch (e) {
    if (mine !== loadGen) return;
    for (const s of [state.price, state.volume, state.volMa, state.rsi, state.rsiMa,
                     state.ema20, state.ema50, state.bbUpper, state.bbBasis, state.bbLower]) s.setData([]);
    // Drop the previous instrument's bars too, or the magnet would snap new
    // anchors to OHLC that belongs to no bar now on screen.
    state.candleByTime = null;
    state.lastInd = {};
    state.candles = []; state.lastCandleTime = null; stopLive();
    applyMacd();                 // clears the MACD series if the pane is open
    clearLines();
    $('#levels').innerHTML = '';
    state.drawings.detachAll();
    syncPicker();
    state.markers.setMarkers([]);
    state.legend.setCandles([]);
    setStatus(`chart unavailable: ${e.message}`, true);
  }
}
// ── Live candle poll (Option 2) ──────────────────────────────────────────────
// Between full loads, tick the forming bar in place from /api/candle/latest (the
// exchange's own last element is the still-forming candle). When a newer bar
// appears, fall back to a full reload so indicators, markers and engine lines
// take it in. Candle time stays UTC throughout; only panes.js shifts the display.
let liveTimer = null;
/** Poll cadence by timeframe — faster bars refresh sooner. */
function liveSeconds(tf) {
  const t = (tf || '').toUpperCase();
  if (t === '1H') return 10;
  if (t === '4H') return 15;
  return 30;                       // 1D and anything coarser
}
function stopLive() { if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; } }
function scheduleLive() {
  stopLive();
  liveTimer = setTimeout(tickLive, liveSeconds(state.tf) * 1000);
}
async function tickLive() {
  liveTimer = null;
  // No instrument yet, or the tab is hidden: skip the fetch, keep the loop alive.
  if (!state.symbol || !state.tf || state.lastCandleTime == null || document.hidden) {
    scheduleLive();
    return;
  }
  const mine = loadGen;
  try {
    const d = await getJSON(`/api/candle/latest?symbol=${encodeURIComponent(state.symbol)}`
      + `&tf=${encodeURIComponent(state.tf)}`);
    if (mine !== loadGen) return;  // a symbol/tf switch or reload started meanwhile
    const cs = d.candles || [];
    if (!cs.length) { scheduleLive(); return; }
    const newest = cs[cs.length - 1];
    if (newest.time > state.lastCandleTime) {
      // A bar has closed — reload so the indicators, markers and engine lines
      // include it, keeping the viewer's zoom and pan.
      await loadChart(state.symbol, state.tf, { fit: false });
      return;                      // loadChart reschedules the loop itself
    }
    // Same forming bar: refresh its OHLC and volume in place. Never touch a bar
    // older than the newest — update() only accepts a time >= the series' last.
    for (const c of cs) {
      if (c.time < state.lastCandleTime) continue;
      state.price.update(c);
      state.volume.update(volumeBar(c));
      state.candleByTime.set(c.time, c);
      if (state.candles.length) state.candles[state.candles.length - 1] = c;
    }
    state.legend.setCandles(state.candles);
  } catch (e) {
    // Transient exchange / network hiccup; the next tick retries.
  }
  scheduleLive();
}

state.loadChart = loadChart;

export async function boot() {
  // The library is one pinned CDN script. If it did not load there is no chart
  // to build, and buildChart would throw before anything could report why.
  if (!window.LightweightCharts) {
    setStatus('charting library did not load — check the network or the CDN', true);
    return;
  }
  Object.assign(state, buildChart($('#chart')));
  // One markers handle for the page's lifetime; loads call setMarkers on it.
  state.markers = window.LightweightCharts.createSeriesMarkers(state.price, []);
  state.legend = attachLegend({ chart: state.chart, price: state.price,
                                els: { ohlc: $('#ohlc'), badge: $('#badge') } });
  // Drawings: the store attaches primitives to the candlestick series, the rail
  // picks the tool and the pointer handlers turn gestures into anchors.
  // Config first: whether writes are on decides how the rail and the store behave.
  // If it cannot be read, assume read-only — the safe side.
  try {
    state.cfg = await getJSON('/api/config');
  } catch (e) {
    setStatus(`config unavailable: ${e.message}`, true);
  }
  const canWrite = !!state.cfg.writes;
  state.drawings = new DrawingStore({ chart: state.chart, series: state.price,
                                      readOnly: !canWrite, getCandles: () => state.candles });
  state.history = new History(state.drawings);
  state.drawTools = attachDrawTools($('#chart'));
  state.toolbar = attachToolbar($('#rail'),
                                { onTool: (t) => state.drawTools.setTool(t), canWrite });
  attachStylePicker();
  // Price alerts: TradingView-style floating `+` on the right price axis + alert lines + sidebar list.
  state.alerts = attachAlerts({
    chart: state.chart, price: state.price, chartEl: $('#chart'),
    plusEl: $('#price-plus'), popEl: $('#alert-pop'), listEl: $('#alerts-body'),
    toastEl: $('#alert-toast'), addBtnEl: $('#al-add-btn'),
    canWrite,
    getSymbol: () => state.symbol,
    getLastPrice: () => (state.candles && state.candles.length ? state.candles[state.candles.length - 1].close : null),
    onPickSymbol: (s) => loadChart(s, state.tf),
    setStatus,
  });
  // Right-hand watchlist: TradingView-style 4-col list + detail card + feeds alerts (single poll).
  state.watchlist = attachWatchlist({
    el: $('#watchlist'), onPick: (s) => loadChart(s, state.tf),
    onAlerts: (alerts) => state.alerts.applyAlerts(alerts),
    canWrite, getExchange: () => state.cfg.exchange, setStatus,
  });
  // Sidebar tab switcher: Watchlist ↔ Alerts
  $('#watchlist').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-side-tab]');
    if (!tab) return;
    const which = tab.dataset.sideTab;
    for (const b of $('#watchlist').querySelectorAll('[data-side-tab]')) {
      b.classList.toggle('on', b.dataset.sideTab === which);
    }
    $('#wl-view').classList.toggle('on', which === 'wl');
    $('#al-view').classList.toggle('on', which === 'al');
  });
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

  // The live poll skips fetches while the tab is hidden; tick again on return.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.lastCandleTime != null) scheduleLive(); });

  // Top-bar tools: fit every bar, save the chart as a PNG, toggle fullscreen.
  $('#tool-fit').addEventListener('click', () => state.chart.timeScale().fitContent());
  $('#tool-shot').addEventListener('click', () => {
    const canvas = state.chart.takeScreenshot();
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${state.symbol || 'chart'}_${state.tf}.png`;
    a.click();
  });
  $('#tool-full').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  });

  // Chart controls: magnet (snap to OHLC), log/linear scale, hide drawings.
  $('#tool-magnet').addEventListener('click', () => {
    state.magnet = !state.magnet;
    $('#tool-magnet').classList.toggle('on', state.magnet);
  });
  let logScale = false;
  $('#tool-log').addEventListener('click', () => {
    logScale = !logScale;
    const LC = window.LightweightCharts;
    state.price.priceScale().applyOptions(
      { mode: logScale ? LC.PriceScaleMode.Logarithmic : LC.PriceScaleMode.Normal });
    $('#tool-log').classList.toggle('on', logScale);
  });
  $('#tool-hide').addEventListener('click', async () => {
    state.drawingsHidden = !state.drawingsHidden;
    $('#tool-hide').classList.toggle('on', state.drawingsHidden);
    if (state.drawingsHidden) { state.drawings.detachAll(); syncPicker(); }
    else await loadDrawings(state.symbol, state.tf);
  });

  // Keep-drawing: stay on the tool after each commit (attachDrawTools reads the flag).
  $('#tool-keep').addEventListener('click', () => {
    state.keepDrawing = !state.keepDrawing;
    $('#tool-keep').classList.toggle('on', state.keepDrawing);
  });
  // Lock: existing drawings ignore selection and dragging; drawing new ones still works.
  $('#tool-lock').addEventListener('click', () => {
    state.locked = !state.locked;
    $('#tool-lock').classList.toggle('on', state.locked);
    if (state.locked) { state.drawings.select(null); syncPicker(); }
  });
  // Clear-all: drop every drawing on this instrument, once confirmed.
  $('#tool-clear').addEventListener('click', async () => {
    if (state.drawings.readOnly) return;
    const n = state.drawings.all().length;
    if (!n || !window.confirm(`Remove all ${n} drawing(s) on ${state.symbol}?`)) return;
    try {
      await state.drawings.clear();
      if (state.history) { state.history.reset(); syncHist(); }
    } catch (e) {
      setStatus(`clear failed: ${e.message}`, true);
    }
    syncPicker();
  });
  // Writes off: the drawing-management controls have nothing to act on.
  if (!canWrite) for (const id of ['#tool-keep', '#tool-lock', '#tool-clear']) {
    const b = $(id);
    if (b) { b.disabled = true; b.title = 'read-only — set web.write_token to draw'; }
  }

  // Undo / redo the drawing history (also bound to Ctrl+Z / Ctrl+Y in attachDrawTools).
  $('#tool-undo').addEventListener('click', () => {
    if (state.history) state.history.undo().then(() => { syncPicker(); syncHist(); },
                                                 (e) => setStatus(`undo failed: ${e.message}`, true));
  });
  $('#tool-redo').addEventListener('click', () => {
    if (state.history) state.history.redo().then(() => { syncPicker(); syncHist(); },
                                                 (e) => setStatus(`redo failed: ${e.message}`, true));
  });
  syncHist();

  // Indicators menu: a dropdown of optional studies, each toggling the
  // visibility of series the page already loaded. MACD also opens its pane.
  const indBtn = $('#ind-btn');
  const indMenu = $('#ind-menu');
  indBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = indMenu.classList.toggle('open');
    indBtn.classList.toggle('on', open);
  });
  document.addEventListener('click', (e) => {
    if (indMenu.contains(e.target) || e.target === indBtn) return;
    indMenu.classList.remove('open');
    indBtn.classList.remove('on');
  });
  // EMA/BB are overlays on the price pane (toggle visibility); MACD gets its own
  // pane, created and removed on demand (see toggleMacd).
  const STUDIES = {
    ema20: () => [state.ema20],
    ema50: () => [state.ema50],
    bb: () => [state.bbUpper, state.bbBasis, state.bbLower],
  };
  indMenu.addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-ind]');
    if (!cb) return;
    if (cb.dataset.ind === 'macd') { toggleMacd(cb.checked); return; }
    for (const s of (STUDIES[cb.dataset.ind] || (() => []))()) s.applyOptions({ visible: cb.checked });
  });

  // A chart is linkable: ?symbol=&tf= wins, else the first watch. A hand-typed
  // `tf=1h` is matched case-insensitively against the rail's own values, so the
  // header, the active button and the drawings key agree on one spelling.
  const q = new URLSearchParams(location.search);
  const watch = (state.cfg.watches || [])[0] || {};
  const asked = (q.get('tf') || '').trim().toUpperCase();
  const urlTf = TFS.find(t => t.tf.toUpperCase() === asked);
  await loadChart((q.get('symbol') || '').trim().toUpperCase() || watch.symbol || syms[0],
                  (urlTf && urlTf.tf) || watch.tf || TFS[0].tf);
}

// A module's rejected promise is otherwise silent: without this the page is
// blank and the console the only clue.
boot().catch((e) => setStatus(`chart failed to start: ${e.message}`, true));
