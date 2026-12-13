// An info line: a two-anchor trendline carrying a readout chip — signed price
// delta, percent change, bars spanned and the screen angle. Persisted (unlike the
// transient Measure), but the chip is recomputed each render: it is an ephemeral
// display of screen geometry (bars via coordinateToLogical, angle via atan2 of
// pixels), not a journal price/R metric — the same kind of label Measure draws, so
// it stays in JS. CLAUDE.md's "no price/R arithmetic outside analytics.py" governs
// journal metrics (win rate, R, PnL), not a drawing's own on-canvas readout.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';
import { priceDecimals, fmt, pctChange } from '../format.js';

export class InfoLine extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'infoline', points, style });
  }

  static get POINTS() { return 2; }

  /** Signed delta, percent, whole bars spanned, and the line's screen angle. */
  readout(px) {
    const [a, b] = this.points;
    const delta = b.price - a.price;
    const pct = pctChange(a.price, b.price);
    const scale = this._ctx.chart.timeScale();
    const l0 = scale.coordinateToLogical(px[0].x);
    const l1 = scale.coordinateToLogical(px[1].x);
    const bars = l0 === null || l1 === null ? null : Math.round(Math.abs(l1 - l0));
    const ang = Math.round(Math.atan2(px[0].y - px[1].y, px[1].x - px[0].x) * 180 / Math.PI);
    const sign = delta > 0 ? '+' : '';
    const d = fmt(delta, priceDecimals(Math.abs(delta) || a.price));
    const p = pct === null ? 'n/a' : `${sign}${fmt(pct, 2)}%`;
    return `${sign}${d}  (${p})  ${bars === null ? 'n/a' : bars}b  ${ang}°`;
  }

  render(scope, px) {
    const [a, b] = px;
    const color = this.color();
    strokeSegment(scope, a, b, { color, width: this.lineWidth() });
    if (this.selected) for (const p of px) strokeHandle(scope, p, color);
    fillLabel(scope, this.readout(px), (a.x + b.x) / 2, Math.min(a.y, b.y) - 16, { color });
  }
}
