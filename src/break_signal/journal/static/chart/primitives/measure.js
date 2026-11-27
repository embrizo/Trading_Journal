// The ruler: a box between two points with a readout of the price delta, the
// percentage and the bar count. It is a transient overlay and never persisted,
// which is why it is not in the store's registry (the table's CHECK would reject
// the kind). main.js attaches it straight to the series and drops it on the next
// click; attached() repaints it itself, so it needs nothing from the store.

import { DrawingPrimitive, strokeSegment } from './base.js';
import { priceDecimals, fmt, pctChange } from '../format.js';

const UP_COLOR = '#2a9d8f';
const DOWN_COLOR = '#e63946';
const LABEL_PX = 12;
const LABEL_TEXT = '#f1f3f7';

export class Measure extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'measure', points, style });
  }

  static get POINTS() { return 2; }

  /** The readout: signed delta, percent change, and whole bars spanned. */
  readout(px) {
    const [a, b] = this.points;
    const delta = b.price - a.price;
    const pct = pctChange(a.price, b.price);
    const scale = this._ctx.chart.timeScale();
    const l0 = scale.coordinateToLogical(px[0].x);
    const l1 = scale.coordinateToLogical(px[1].x);
    const bars = l0 === null || l1 === null ? null : Math.round(Math.abs(l1 - l0));
    const sign = delta > 0 ? '+' : '';
    const d = fmt(delta, priceDecimals(Math.abs(delta) || a.price));
    const p = pct === null ? 'n/a' : `${sign}${fmt(pct, 2)}%`;
    return `${sign}${d}  (${p})  ${bars === null ? 'n/a' : bars} bars`;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const color = b.y <= a.y ? UP_COLOR : DOWN_COLOR;     // up the screen is up in price
    const x = Math.min(a.x, b.x) * hr;
    const y = Math.min(a.y, b.y) * vr;
    const w = Math.abs(b.x - a.x) * hr;
    const h = Math.abs(b.y - a.y) * vr;
    c.save();
    c.globalAlpha = 0.15;
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
    c.restore();
    strokeSegment(scope, a, b, { color, width: 1, dash: [4, 3] });

    const text = this.readout(px);
    c.save();
    c.font = `${LABEL_PX * vr}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const pad = 6 * hr;
    const tw = c.measureText(text).width;
    const cx = x + w / 2;
    const cy = y - (LABEL_PX + 4) * vr;
    c.fillStyle = color;
    c.fillRect(cx - tw / 2 - pad, cy - (LABEL_PX * vr) / 2 - 3 * vr, tw + pad * 2, LABEL_PX * vr + 6 * vr);
    c.fillStyle = LABEL_TEXT;
    c.fillText(text, cx, cy);
    c.restore();
  }
}
