// The ruler & shared range-box renderer: a shaded box between two points with
// inner crosshair arrows and a TradingView-style multi-line info card showing
// price delta + %, bar count + elapsed duration, and cumulative volume.
//
// `Measure` itself is a transient overlay and never persisted (not in the
// store's registry). `DatePriceRange` (datepricerange.js) reuses
// `renderRangeBox` for the persisted, selectable, color-customizable tool.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';
import { priceDecimals, fmt, pctChange, msToSec, formatDuration, formatVolume } from '../format.js';

export const RANGE_UP_COLOR = '#2962ff';
export const RANGE_DOWN_COLOR = '#e63946';
const LABEL_PX = 12;
const LABEL_TEXT = '#f1f3f7';
const DEFAULT_FILL_ALPHA = 0.16;

function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function drawArrowHead(c, tx, ty, dx, dy, size, color) {
  const len = Math.hypot(dx, dy);
  if (!len) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  c.save();
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(tx, ty);
  c.lineTo(tx - ux * size + px * size * 0.55, ty - uy * size + py * size * 0.55);
  c.lineTo(tx - ux * size - px * size * 0.55, ty - uy * size - py * size * 0.55);
  c.closePath();
  c.fill();
  c.restore();
}

/** Compute the 2–3 readout lines for a range between points[0] and points[1]. */
export function rangeReadoutLines(prim, px, candles) {
  const [a, b] = prim.points;
  const delta = b.price - a.price;
  const pct = pctChange(a.price, b.price);
  const scale = prim._ctx.chart.timeScale();
  const l0 = scale.coordinateToLogical(px[0].x);
  const l1 = scale.coordinateToLogical(px[1].x);
  const bars = l0 === null || l1 === null ? null : Math.round(Math.abs(l1 - l0));
  const sign = delta > 0 ? '+' : '';
  const d = fmt(delta, priceDecimals(Math.abs(delta) || a.price));
  const p = pct === null ? 'n/a' : `${sign}${fmt(pct, 2)}%`;

  const lines = [`${sign}${d} (${p})`];
  const dur = formatDuration(Math.abs(b.ts - a.ts));
  const barsTxt = bars === null ? 'n/a bars' : `${bars} bar${bars === 1 ? '' : 's'}`;
  lines.push(dur ? `${barsTxt}, ${dur}` : barsTxt);

  if (Array.isArray(candles) && candles.length) {
    const loSec = msToSec(Math.min(a.ts, b.ts));
    const hiSec = msToSec(Math.max(a.ts, b.ts));
    let volSum = 0;
    let count = 0;
    for (let i = 0; i < candles.length; i++) {
      const bar = candles[i];
      if (bar.time >= loSec && bar.time <= hiSec && Number.isFinite(bar.volume)) {
        volSum += bar.volume;
        count += 1;
      }
    }
    if (count > 0) lines.push(`Vol ${formatVolume(volSum)}`);
  }
  return lines;
}

/** Shared TradingView-style range box + center crosshair arrows + multi-line card. */
export function renderRangeBox(prim, scope, px, {
  color,
  fillAlpha = DEFAULT_FILL_ALPHA,
  lineWidth = 1,
  candles = null,
  selected = false,
} = {}) {
  const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize } = scope;
  const [a, b] = px;
  const up = b.y <= a.y;
  const col = color || (up ? RANGE_UP_COLOR : RANGE_DOWN_COLOR);

  const x = Math.min(a.x, b.x) * hr;
  const y = Math.min(a.y, b.y) * vr;
  const w = Math.abs(b.x - a.x) * hr;
  const h = Math.abs(b.y - a.y) * vr;

  // 1. Shaded range box
  c.save();
  c.globalAlpha = fillAlpha;
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
  c.restore();

  // Subtle border when selected so edges are obvious to grab
  if (selected) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    for (const [p, q] of [[a, tr], [tr, b], [b, bl], [bl, a]]) {
      strokeSegment(scope, p, q, { color: col, width: 1, dash: [3, 3] });
    }
  }

  // 2. Inner crosshair lines + arrowheads
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  if (Math.abs(b.y - a.y) > 4) {
    strokeSegment(scope, { x: midX, y: a.y }, { x: midX, y: b.y }, { color: col, width: lineWidth });
    if (Math.abs(b.y - a.y) > 10) {
      drawArrowHead(c, midX * hr, b.y * vr, 0, (b.y - a.y) * vr, 6 * vr, col);
    }
  }
  if (Math.abs(b.x - a.x) > 4) {
    strokeSegment(scope, { x: a.x, y: midY }, { x: b.x, y: midY }, { color: col, width: lineWidth });
    if (Math.abs(b.x - a.x) > 10) {
      drawArrowHead(c, b.x * hr, midY * vr, (b.x - a.x) * hr, 0, 6 * hr, col);
    }
  }

  // 3. Rounded multi-line info card
  const lines = rangeReadoutLines(prim, px, candles);
  c.save();
  const fontPx = LABEL_PX * vr;
  const lineH = fontPx * 1.38;
  c.font = `600 ${fontPx}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  let maxTw = 0;
  for (const ln of lines) maxTw = Math.max(maxTw, c.measureText(ln).width);
  const padX = 11 * hr;
  const padY = 7 * vr;
  const cardW = maxTw + padX * 2;
  const cardH = lines.length * lineH + padY * 2;
  const gap = 8 * vr;

  let cardX = x + w / 2 - cardW / 2;
  let cardY = up ? y - cardH - gap : y + h + gap;
  if (bitmapSize) {
    const margin = 4 * vr;
    if (cardY < margin) cardY = y + h + gap;
    if (cardY + cardH > bitmapSize.height - margin) cardY = Math.max(margin, y - cardH - gap);
    cardX = Math.max(4 * hr, Math.min(bitmapSize.width - cardW - 4 * hr, cardX));
  }

  roundRectPath(c, cardX, cardY, cardW, cardH, 6 * vr);
  c.fillStyle = col;
  c.fill();

  c.fillStyle = LABEL_TEXT;
  const textX = cardX + cardW / 2;
  for (let i = 0; i < lines.length; i++) {
    c.fillText(lines[i], textX, cardY + padY + lineH * (i + 0.5));
  }
  c.restore();

  if (selected) {
    for (const p of px) strokeHandle(scope, p, col);
  }
}

export class Measure extends DrawingPrimitive {
  constructor({ points, style, getCandles } = {}) {
    super({ kind: 'measure', points, style });
    this._getCandles = getCandles || null;
  }

  static get POINTS() { return 2; }

  readout(px) {
    const candles = this._getCandles ? this._getCandles() : null;
    return rangeReadoutLines(this, px, candles).join('  ');
  }

  render(scope, px) {
    const candles = this._getCandles ? this._getCandles() : null;
    renderRangeBox(this, scope, px, {
      color: this.style.color || null,
      fillAlpha: this.fillAlpha(DEFAULT_FILL_ALPHA),
      lineWidth: 1,
      candles,
      selected: false,
    });
  }
}
