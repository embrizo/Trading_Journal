// Trend-based Fibonacci extension: three anchors. A→B is the impulse, C the
// retracement it starts from; the extension levels project the A→B move out from
// C (price = C + (B-A)·ratio) as labelled horizontal lines, like TradingView's
// "Trend-based fib extension".

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';
import { priceDecimals, fmt } from '../format.js';

export const EXT_LEVELS = [0, 0.382, 0.618, 1, 1.618, 2.618];
const EXT_COLOR = '#4cc9f0';
const LABEL_PX = 11;

export class FibExt extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'fibext', points, style });
  }

  static get POINTS() { return 3; }

  color() { return this.style.color || EXT_COLOR; }

  /** `{ratio, price, y}` for each on-scale level, projected from C. */
  levels() {
    const [a, b, c] = this.points;
    const series = this._ctx && this._ctx.series;
    if (!a || !b || !c || !series) return [];
    const move = b.price - a.price;
    const out = [];
    for (const ratio of EXT_LEVELS) {
      const price = c.price + move * ratio;
      const y = series.priceToCoordinate(price);
      if (y !== null) out.push({ ratio, price, y });
    }
    return out;
  }

  /** The A→B→C skeleton plus every level row, so any of them grabs the drawing. */
  segments(px) {
    const x0 = Math.min(px[0].x, px[1].x, px[2].x);
    const x1 = Math.max(px[0].x, px[1].x, px[2].x);
    const rows = this.levels().map(l => [{ x: x0, y: l.y }, { x: x1, y: l.y }]);
    return [[px[0], px[1]], [px[1], px[2]], ...rows];
  }

  render(scope, px) {
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const x0 = Math.min(px[0].x, px[1].x, px[2].x);
    const x1 = Math.max(px[0].x, px[1].x, px[2].x);
    // The faint impulse skeleton A→B→C.
    strokeSegment(scope, px[0], px[1], { color: this.color(), width: 1, dash: [4, 4] });
    strokeSegment(scope, px[1], px[2], { color: this.color(), width: 1, dash: [4, 4] });
    ctx.save();
    ctx.fillStyle = this.color();
    ctx.font = `${LABEL_PX * vr}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    for (const l of this.levels()) {
      strokeSegment(scope, { x: x0, y: l.y }, { x: x1, y: l.y }, { color: this.color(), width: 1 });
      ctx.fillText(`${l.ratio} (${fmt(l.price, priceDecimals(l.price))})`, (x1 - 4) * hr, (l.y - 2) * vr);
    }
    ctx.restore();
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
