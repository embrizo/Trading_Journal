// Gann box: two anchors mark opposite corners. The box is divided by gridlines at
// Gann/fib ratios (0, .25, .382, .5, .618, .75, 1) both horizontally and
// vertically, with a faint wash inside — like TradingView's Gann box.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const RATIOS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const BOX_COLOR = '#4cc9f0';
const FILL_ALPHA = 0.06;

export class GannBox extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'gannbox', points, style });
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || BOX_COLOR; }

  /** The four outer edges, so the border — not the interior — is the grab target. */
  segments([a, b]) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    return [[a, tr], [tr, b], [b, bl], [bl, a]];
  }

  render(scope, px) {
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const y1 = Math.max(a.y, b.y);
    ctx.save();
    ctx.globalAlpha = this.fillAlpha(FILL_ALPHA);
    ctx.fillStyle = this.color();
    ctx.fillRect(x0 * hr, y0 * vr, (x1 - x0) * hr, (y1 - y0) * vr);
    ctx.restore();
    // Inner gridlines at each ratio, both directions; endpoints (0 and 1) are
    // the box border.
    for (const r of RATIOS) {
      const gx = x0 + (x1 - x0) * r;
      const gy = y0 + (y1 - y0) * r;
      const w = r === 0 || r === 1 ? this.lineWidth() : 1;
      strokeSegment(scope, { x: gx, y: y0 }, { x: gx, y: y1 }, { color: this.color(), width: w });
      strokeSegment(scope, { x: x0, y: gy }, { x: x1, y: gy }, { color: this.color(), width: w });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
