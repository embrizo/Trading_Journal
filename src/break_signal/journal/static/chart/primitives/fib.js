// Fibonacci retracement: seven fixed levels as horizontal lines between the two
// anchors, each labelled at the right with its ratio and price. Level 0 sits on
// anchor B and level 1 on anchor A, so the ratios read as a retracement of A→B.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';
import { priceDecimals, fmt } from '../format.js';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_COLOR = '#f4a261';
const LABEL_PX = 11;

export class Fib extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'fib', points, style });
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || FIB_COLOR; }

  /** The levels that are on scale: `{ratio, price, y}` for each. */
  levels() {
    const [a, b] = this.points;
    const series = this._ctx && this._ctx.series;
    if (!a || !b || !series) return [];
    const out = [];
    for (const ratio of FIB_LEVELS) {
      const price = b.price + (a.price - b.price) * ratio;
      const y = series.priceToCoordinate(price);
      if (y !== null) out.push({ ratio, price, y });
    }
    return out;
  }

  /** Each level, between the anchors' x range, as a grabbable segment. */
  segments(px) {
    const x0 = Math.min(px[0].x, px[1].x);
    const x1 = Math.max(px[0].x, px[1].x);
    return this.levels().map(l => [{ x: x0, y: l.y }, { x: x1, y: l.y }]);
  }

  // hitTest is inherited: base.js already tests the handles and then every
  // segment, which is exactly the level rows segments() returns above.

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    // Build the rows straight from `levels` and the anchor x-range rather than
    // calling segments() (which recomputes levels() again) — one pass per frame.
    const x0 = Math.min(px[0].x, px[1].x);
    const x1 = Math.max(px[0].x, px[1].x);
    const levels = this.levels();
    c.save();
    c.fillStyle = this.color();
    c.font = `${LABEL_PX * vr}px sans-serif`;
    c.textAlign = 'right';
    c.textBaseline = 'bottom';
    levels.forEach((l) => {
      strokeSegment(scope, { x: x0, y: l.y }, { x: x1, y: l.y }, { color: this.color(), width: 1 });
      c.fillText(`${l.ratio} (${fmt(l.price, priceDecimals(l.price))})`,
                 (x1 - 4) * hr, (l.y - 2) * vr);
    });
    c.restore();
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
