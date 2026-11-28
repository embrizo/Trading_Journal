// Fibonacci time zones: two anchors set one time unit (A→B), then vertical lines
// are drawn at Fibonacci multiples of that unit — 0,1,2,3,5,8,13,21,34 bars from
// A — each labelled with its index. The anchors' prices are ignored; only their
// times matter.

import { DrawingPrimitive, pointToPixels, strokeSegment, strokeHandle } from './base.js';

export const FIB_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34];
const TZ_COLOR = '#a78bfa';
const LABEL_PX = 10;

export class FibTime extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'fibtime', points, style });
    this._size = null;
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || TZ_COLOR; }

  /** The x (media px) of each fib zone, or [] while off scale. ts = A + k·(B−A). */
  zoneXs() {
    const [a, b] = this.points;
    if (!a || !b) return [];
    const dt = b.ts - a.ts;
    if (!dt) return [];
    const out = [];
    for (const k of FIB_SEQ) {
      const p = pointToPixels(this._ctx, { ts: a.ts + k * dt, price: a.price });
      if (p) out.push({ k, x: p.x });
    }
    return out;
  }

  segments() {
    const h = this._size ? this._size.height : 100000;
    return this.zoneXs().map(z => [{ x: z.x, y: 0 }, { x: z.x, y: h }]);
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const h = scope.mediaSize.height;
    ctx.save();
    ctx.fillStyle = this.color();
    ctx.font = `${LABEL_PX * vr}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const z of this.zoneXs()) {
      strokeSegment(scope, { x: z.x, y: 0 }, { x: z.x, y: h }, { color: this.color(), width: 1 });
      ctx.fillText(String(z.k), (z.x + 2) * hr, 2 * vr);
    }
    ctx.restore();
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
