// Shared machinery for every /chart drawing: data-space anchors, the Lightweight
// Charts v5 primitive hooks, pixel conversion (including past the newest bar),
// hit testing and dragging. Each shape subclasses DrawingPrimitive and overrides
// render(); nothing shape-specific lives here.

import { msToSec } from '../format.js';

/** Grab tolerance in media pixels: a drawing is "hit" within 6px of its body. */
export const HIT_PX = 6;
const HANDLE_PX = 4;                 // half-width of a selection handle square
const HANDLE_FILL = '#171a21';       // the pane background, so handles read as knobs
const DEFAULT_COLOR = '#a78bfa';
const LABEL_TEXT = '#f1f3f7';        // readout text on a coloured chip

/** Epoch seconds back to epoch milliseconds, the unit the drawings table stores.
 *
 * The inverse of format.js' msToSec. Pixels become a stored `ts` only here, so
 * the ms↔s boundary stays in these two named helpers and nowhere else.
 */
export function secToMs(sec) {
  return Math.round(sec * 1000);
}

/** The charted bar grid: the bars by index plus the spacing of the newest two,
 *  which is what extrapolation past either end rides on.
 *
 * Null for an empty series or one whose times are not plain epoch numbers
 * (business days), in which case callers fall back to timeToCoordinate alone.
 */
function barGrid(series) {
  const bars = series.data();
  const n = bars.length;
  if (!n || typeof bars[n - 1].time !== 'number') return null;
  const last = bars[n - 1].time;
  const step = n > 1 ? last - bars[n - 2].time : 0;
  return { bars, n, last, step: step > 0 ? step : 0 };
}

/** Fractional bar index of an epoch-seconds time, extrapolated on the bar
 *  spacing beyond either end of the data. */
function timeToLogical(grid, t) {
  if (!grid) return null;
  const { bars, n, step } = grid;
  const first = bars[0].time;
  if (t <= first) return step ? (t - first) / step : 0;
  if (t >= grid.last) return step ? n - 1 + (t - grid.last) / step : n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= t) lo = mid; else hi = mid;
  }
  const span = bars[hi].time - bars[lo].time;
  return span > 0 ? lo + (t - bars[lo].time) / span : lo;
}

/** Epoch-seconds time of a bar index: an actual bar time inside the data, and
 *  the bar grid continued at the same spacing outside it — so an anchor can sit
 *  past the newest candle and still have a stable time. */
function logicalToTime(grid, logical) {
  if (!grid) return null;
  const i = Math.round(logical);
  if (i >= 0 && i < grid.n) return grid.bars[i].time;
  if (!grid.step) return grid.last;
  return i < 0 ? grid.bars[0].time + i * grid.step
               : grid.last + (i - (grid.n - 1)) * grid.step;
}

/** A `{ts, price}` anchor to `{x, y}` media pixels, or null when it is off scale.
 *
 * `ctx` is `{chart, series}`, as handed to every primitive by `attached()`.
 */
export function pointToPixels(ctx, point) {
  if (!ctx || !point) return null;
  const { chart, series } = ctx;
  const y = series.priceToCoordinate(point.price);
  if (y === null) return null;
  const scale = chart.timeScale();
  const t = msToSec(point.ts);
  let x = scale.timeToCoordinate(t);
  if (x === null) {
    // There is no bar at this time — the anchor sits past the newest candle (the
    // chart's rightOffset leaves room there), before the oldest one, or between
    // two bars (a `ts` that is not on the grid). Go through the logical index.
    // v5's logicalToCoordinate maps an integer logical to a pixel but returns 0
    // for a fractional one, so interpolate between the two bracketing integers —
    // bar spacing is uniform, so this is exact, and an integer logical (the
    // past-the-end case) interpolates to itself.
    const logical = timeToLogical(barGrid(series), t);
    if (logical === null) {
      x = null;
    } else {
      const lo = Math.floor(logical);
      const xlo = scale.logicalToCoordinate(lo);
      const xhi = scale.logicalToCoordinate(lo + 1);
      x = (xlo === null || xhi === null) ? null : xlo + (xhi - xlo) * (logical - lo);
    }
  }
  return x === null ? null : { x, y };
}

/** Media pixels back to a `{ts, price}` anchor: the inverse of pointToPixels.
 *  `ts` snaps to a bar inside the data and to the bar grid beyond it. */
export function pixelsToPoint(ctx, x, y) {
  if (!ctx) return null;
  const { chart, series } = ctx;
  const price = series.coordinateToPrice(y);
  const logical = chart.timeScale().coordinateToLogical(x);
  if (price === null || logical === null) return null;
  const t = logicalToTime(barGrid(series), logical);
  return t === null ? null : { ts: secToMs(t), price };
}

/** From media-pixel point `a`, heading `dir = {x, y}`, the first point on the
 *  `size` (w×h) pane border — for shapes that run a ray to the edge (pitchfork,
 *  Gann fan). `t` is clamped to ≥0 so the ray only extends forward. */
export function rayToEdge(a, dir, size) {
  const w = size ? size.width : 100000;
  const h = size ? size.height : 100000;
  const { x: dx, y: dy } = dir;
  if (!dx && !dy) return { x: a.x, y: a.y };
  const tx = dx ? ((dx > 0 ? w : 0) - a.x) / dx : Infinity;
  const ty = dy ? ((dy > 0 ? h : 0) - a.y) / dy : Infinity;
  const t = Math.max(0, Math.min(tx, ty));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/** Distance from (px, py) to the segment a→b: the standard projection, clamped
 *  to [0, 1] so it measures to the endpoints rather than the infinite line. */
export function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Stroke a→b (media pixels) inside a bitmap-space scope, so a 1px line is 1
 *  device pixel on a HiDPI screen rather than a blurred two. */
export function strokeSegment(scope, a, b, { color, width = 1, dash = null } = {}) {
  const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  c.save();
  c.strokeStyle = color;
  c.lineWidth = Math.max(1, Math.round(width * vr));
  if (dash) c.setLineDash(dash.map(n => n * hr));
  c.beginPath();
  c.moveTo(a.x * hr, a.y * vr);
  c.lineTo(b.x * hr, b.y * vr);
  c.stroke();
  c.restore();
}

/** A square selection handle centred on a media-pixel point. */
export function strokeHandle(scope, p, color) {
  const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const w = HANDLE_PX * hr;
  const h = HANDLE_PX * vr;
  c.save();
  c.fillStyle = HANDLE_FILL;
  c.strokeStyle = color;
  c.lineWidth = Math.max(1, Math.round(vr));
  c.beginPath();
  c.rect(p.x * hr - w, p.y * vr - h, w * 2, h * 2);
  c.fill();
  c.stroke();
  c.restore();
}

/** A filled text chip centred on a media-pixel point — the readout label shape
 *  the measuring tools and info lines share. Pure painting, like strokeSegment. */
export function fillLabel(scope, text, cx, cy, { color, textColor = LABEL_TEXT, size = 12 } = {}) {
  const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  c.save();
  c.font = `${size * vr}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const pad = 6 * hr;
  const tw = c.measureText(text).width;
  const x = cx * hr;
  const y = cy * vr;
  c.fillStyle = color;
  c.fillRect(x - tw / 2 - pad, y - (size * vr) / 2 - 3 * vr, tw + pad * 2, size * vr + 6 * vr);
  c.fillStyle = textColor;
  c.fillText(text, x, y);
  c.restore();
}

/** The one pane view a drawing needs: it defers painting to its primitive. */
class DrawingPaneView {
  constructor(source) {
    this._source = source;
  }

  /** Above the series, as a drawing on top of price. */
  zOrder() { return 'top'; }

  renderer() {
    const source = this._source;
    return { draw: (target) => source.drawOn(target) };
  }
}

/** A chart drawing.
 *
 * Anchors live in data space (`{ts, price}`, ts in epoch ms) and are projected
 * to pixels on every render pass, so a drawing survives pan, zoom, a resize and
 * a reload. Subclasses override `render(scope, px)` and, where the default
 * anchor-chain geometry is wrong for the shape, `segments()` / `handles()`.
 */
export class DrawingPrimitive {
  constructor({ kind, points, style } = {}) {
    this.kind = kind || 'drawing';
    this.points = (points || []).map(p => ({ ts: Number(p.ts), price: Number(p.price) }));
    this.style = { ...(style || {}) };
    this.id = null;              // /api/drawings row id; null until persisted
    this.selected = false;
    this._ctx = null;
    this._requestUpdate = null;
    this._px = [];
    this._views = [new DrawingPaneView(this)];
  }

  /** How many anchors this kind needs before it is a finished drawing. */
  static get POINTS() { return 2; }

  // ── Lightweight Charts v5 primitive hooks ───────────────────────────────
  attached({ chart, series, requestUpdate }) {
    this._ctx = { chart, series };
    this._requestUpdate = requestUpdate;
    this.updateAllViews();
    // v5.3.0 gotcha, handled here once for every drawing: attachPrimitive
    // schedules no frame of its own. On a fresh page the chart is still settling
    // and repaints anyway, but a primitive attached to a settled chart — a row
    // adopted after a symbol or timeframe switch, or a transient tool that never
    // goes through the store — stays invisible until the next crosshair move.
    // Asking from here covers series.attachPrimitive called directly too.
    this.requestUpdate();
  }

  detached() {
    this._ctx = null;
    this._requestUpdate = null;
  }

  paneViews() { return this._views; }

  /** No price-axis label by default; a level overrides this. */
  priceAxisViews() { return []; }

  /** Re-project the anchors. The chart calls this before each render pass, and
   *  so does every mutation below, so a drag always paints fresh pixels. */
  updateAllViews() {
    this._px = this.points.map(p => pointToPixels(this._ctx, p));
  }

  /** Ask the chart to repaint, after geometry or selection changed. */
  requestUpdate() {
    if (this._requestUpdate) this._requestUpdate();
  }

  // ── geometry ────────────────────────────────────────────────────────────
  /** The projected anchors, or null while any of them is off scale. */
  pixels() {
    return this._px.length && !this._px.some(p => !p) ? this._px : null;
  }

  color() { return this.style.color || DEFAULT_COLOR; }

  lineWidth() { return Number(this.style.width) || 2; }

  fillAlpha(defaultAlpha = 0.12) {
    const a = Number(this.style.fillAlpha);
    return Number.isFinite(a) && a >= 0 && a <= 1 ? a : defaultAlpha;
  }

  /** Pixel segments the body can be grabbed by. Default: the anchor chain. */
  segments(px) {
    const out = [];
    for (let i = 1; i < px.length; i++) out.push([px[i - 1], px[i]]);
    return out;
  }

  /** Grabbable handles, index-aligned with `points`. Default: the anchors. */
  handles(px) { return px; }

  /** Is (x, y) within HIT_PX of this drawing? */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    return this.segments(px)
      .some(([a, b]) => distanceToSegment(x, y, a.x, a.y, b.x, b.y) <= HIT_PX);
  }

  /** Index of the handle under (x, y), or -1 — which anchor a drag moves. */
  hitHandle(x, y) {
    const px = this.pixels();
    if (!px) return -1;
    const hs = this.handles(px);
    for (let i = 0; i < hs.length; i++) {
      if (Math.hypot(x - hs[i].x, y - hs[i].y) <= HIT_PX) return i;
    }
    return -1;
  }

  // ── mutation ────────────────────────────────────────────────────────────
  setSelected(on) {
    const next = !!on;
    if (next === this.selected) return;
    this.selected = next;
    this.requestUpdate();
  }

  /** Move one anchor to a data-space point (dragging a handle). */
  movePoint(i, { ts, price } = {}) {
    const p = this.points[i];
    if (!p) return;
    if (Number.isFinite(ts)) p.ts = ts;
    if (Number.isFinite(price)) p.price = price;
    this.updateAllViews();
    this.requestUpdate();
  }

  /** Shift every anchor (dragging the whole object). */
  moveBy(dTs, dPrice) {
    if (!Number.isFinite(dTs) || !Number.isFinite(dPrice)) return;
    for (const p of this.points) {
      p.ts += dTs;
      p.price += dPrice;
    }
    this.updateAllViews();
    this.requestUpdate();
  }

  // ── painting ────────────────────────────────────────────────────────────
  drawOn(target) {
    const px = this.pixels();
    if (!px || px.length < this.constructor.POINTS) return;
    target.useBitmapCoordinateSpace(scope => this.render(scope, px));
  }

  /** Paint the shape. `px` are the media-pixel anchors; override in a subclass. */
  render() {}

  /** The /api/drawings payload for this drawing. `ts` stays in milliseconds, so
   *  the column matches signals and trades; an empty style stays NULL. */
  toJSON() {
    const style = Object.keys(this.style).length ? this.style : undefined;
    return { kind: this.kind, points: this.points.map(p => ({ ts: p.ts, price: p.price })), style };
  }
}
