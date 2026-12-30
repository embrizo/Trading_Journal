// Flag Mark: 1-anchor TradingView-style flag pin on the chart.

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

const DEFAULT_COLOR = '#e9c46a';

export class Flag extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'flag', points, style });
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || DEFAULT_COLOR; }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px || !px.length) return false;
    return Math.hypot(x - px[0].x, y - (px[0].y - 10)) <= 16 + HIT_PX;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const x = px[0].x * hr;
    const y = px[0].y * vr;
    const col = this.color();
    const scale = 1 + (this.lineWidth() - 1) * 0.2;
    const sx = scale * hr;
    const sy = scale * vr;

    c.save();
    // Pole
    c.strokeStyle = col;
    c.lineWidth = Math.max(2, Math.round(2 * vr));
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x, y - 22 * sy);
    c.stroke();

    // Flag pennant
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x, y - 22 * sy);
    c.lineTo(x + 16 * sx, y - 16 * sy);
    c.lineTo(x, y - 10 * sy);
    c.closePath();
    c.fill();
    c.restore();

    if (this.selected) strokeHandle(scope, px[0], col);
  }
}
