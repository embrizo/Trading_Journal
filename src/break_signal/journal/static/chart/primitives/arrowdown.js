// Arrow Down marker: 1-anchor bold downward arrow glyph (default red, customisable).

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

const DOWN_COLOR = '#e76f51';

export class ArrowDown extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'arrowdown', points, style });
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || DOWN_COLOR; }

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
    c.moveTo(x, y + s);
    c.lineTo(x + s * 0.72, y);
    c.lineTo(x + s * 0.28, y);
    c.lineTo(x + s * 0.28, y - s * 0.85);
    c.lineTo(x - s * 0.28, y - s * 0.85);
    c.lineTo(x - s * 0.28, y);
    c.lineTo(x - s * 0.72, y);
    c.closePath();
    c.fill();
    c.restore();

    if (this.selected) strokeHandle(scope, px[0], col);
  }
}
