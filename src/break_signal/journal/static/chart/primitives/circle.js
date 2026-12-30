// Circle: 2 anchors — [0] center, [1] point on the circumference.

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

const FILL_ALPHA = 0.12;

export class Circle extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'circle', points, style });
  }

  static get POINTS() { return 2; }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    const [c, edge] = px;
    const r = Math.hypot(edge.x - c.x, edge.y - c.y);
    const d = Math.hypot(x - c.x, y - c.y);
    return Math.abs(d - r) <= HIT_PX + 2;
  }

  render(scope, px) {
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [c, edge] = px;
    const rx = Math.hypot(edge.x - c.x, edge.y - c.y);
    const col = this.color();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(c.x * hr, c.y * vr, Math.max(1, rx * hr), Math.max(1, rx * vr), 0, 0, Math.PI * 2);
    ctx.globalAlpha = this.fillAlpha(FILL_ALPHA);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1, Math.round(this.lineWidth() * vr));
    ctx.stroke();
    ctx.restore();

    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
