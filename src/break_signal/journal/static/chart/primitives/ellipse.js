// Ellipse / circle bounded by two opposite-corner anchors, with customizable
// border colour, width, and fill opacity.

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

const FILL_ALPHA = 0.12;

export class Ellipse extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'ellipse', points, style });
  }

  static get POINTS() { return 2; }

  /** Hit test on the ellipse perimeter (within HIT_PX) or either corner handle. */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    const [a, b] = px;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const rx = Math.abs(b.x - a.x) / 2;
    const ry = Math.abs(b.y - a.y) / 2;
    if (rx < 2 || ry < 2) return Math.hypot(x - cx, y - cy) <= HIT_PX;
    const nx = (x - cx) / rx;
    const ny = (y - cy) / ry;
    const dist = Math.hypot(nx, ny);
    // Approximate radial pixel distance from the perimeter
    const approxR = (rx + ry) / 2;
    return Math.abs(dist - 1) * approxR <= HIT_PX + 2;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const cx = ((a.x + b.x) / 2) * hr;
    const cy = ((a.y + b.y) / 2) * vr;
    const rx = Math.max(1, (Math.abs(b.x - a.x) / 2) * hr);
    const ry = Math.max(1, (Math.abs(b.y - a.y) / 2) * vr);
    const col = this.color();

    c.save();
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = col;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = col;
    c.lineWidth = Math.max(1, Math.round(this.lineWidth() * vr));
    c.stroke();
    c.restore();

    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
