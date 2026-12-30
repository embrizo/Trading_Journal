// Three-anchor closed triangle with customizable colour, width, and fill opacity.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const FILL_ALPHA = 0.12;

export class Triangle extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'triangle', points, style });
  }

  static get POINTS() { return 3; }

  segments([a, b, c]) {
    return [[a, b], [b, c], [c, a]];
  }

  render(scope, px) {
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b, c] = px;
    const col = this.color();

    ctx.save();
    ctx.globalAlpha = this.fillAlpha(FILL_ALPHA);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(a.x * hr, a.y * vr);
    ctx.lineTo(b.x * hr, b.y * vr);
    ctx.lineTo(c.x * hr, c.y * vr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const w = this.lineWidth();
    for (const [p, q] of this.segments(px)) strokeSegment(scope, p, q, { color: col, width: w });
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
