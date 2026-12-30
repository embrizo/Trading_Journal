// Arrow Up marker: 1-anchor bold upward arrow glyph (default green, customisable).

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

const UP_COLOR = '#2a9d8f';

export class ArrowUp extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'arrowup', points, style });
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || UP_COLOR; }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px || !px.length) return false;
    return Math.hypot(x - px[0].x, y - px[0].y) <= 14 + HIT_PX;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const x = px[0].x * hr;
    const y = px[0].y * vr;
    const s = (10 + this.lineWidth() * 2) * vr;
    const col = this.color();

    c.save();
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x, y - s);
    c.lineTo(x + s * 0.72, y);
    c.lineTo(x + s * 0.28, y);
    c.lineTo(x + s * 0.28, y + s * 0.85);
    c.lineTo(x - s * 0.28, y + s * 0.85);
    c.lineTo(x - s * 0.28, y);
    c.lineTo(x - s * 0.72, y);
    c.closePath();
    c.fill();
    c.restore();

    if (this.selected) strokeHandle(scope, px[0], col);
  }
}
