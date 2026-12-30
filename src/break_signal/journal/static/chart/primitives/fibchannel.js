// Fib Channel: 3 anchors — A→B defines the base trendline, C sets the 1.0 parallel
// offset. Draws parallel rails at Fibonacci ratios (0, 0.236, 0.382, 0.5, 0.618, 0.786, 1).

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const DEFAULT_COLOR = '#e9c46a';
const FILL_ALPHA = 0.08;

export class FibChannel extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'fibchannel', points, style });
  }

  static get POINTS() { return 3; }

  color() { return this.style.color || DEFAULT_COLOR; }

  _rail([a, b, c], r) {
    // Offset vector from A to C scaled by ratio r
    const ox = (c.x - a.x) * r;
    const oy = (c.y - a.y) * r;
    return [{ x: a.x + ox, y: a.y + oy }, { x: b.x + ox, y: b.y + oy }];
  }

  segments(px) {
    return [this._rail(px, 0), this._rail(px, 1), this._rail(px, 0.5)];
  }

  render(scope, px) {
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const col = this.color();
    const w = this.lineWidth();
    const [a0, b0] = this._rail(px, 0);
    const [a1, b1] = this._rail(px, 1);

    ctx.save();
    ctx.globalAlpha = this.fillAlpha(FILL_ALPHA);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(a0.x * hr, a0.y * vr);
    ctx.lineTo(b0.x * hr, b0.y * vr);
    ctx.lineTo(b1.x * hr, b1.y * vr);
    ctx.lineTo(a1.x * hr, a1.y * vr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.font = `${10 * vr}px sans-serif`;
    ctx.fillStyle = col;
    ctx.textBaseline = 'middle';
    for (const r of RATIOS) {
      const [p, q] = this._rail(px, r);
      const isEdge = r === 0 || r === 1;
      strokeSegment(scope, p, q, { color: col, width: isEdge ? w : 1, dash: isEdge ? null : [4, 3] });
      ctx.fillText(String(r), (q.x + 5) * hr, q.y * vr);
    }
    ctx.restore();

    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
