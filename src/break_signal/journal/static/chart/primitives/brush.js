// Freehand brush: variable-length list of {ts, price} points sampled on drag.
// Persists as a standard drawing row; selectable and draggable as a whole.

import { DrawingPrimitive, strokeHandle } from './base.js';

export class Brush extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'brush', points, style });
  }

  static get POINTS() { return 2; }
  static get FREEHAND() { return true; }

  /** Only expose start & end handles so a 100-point stroke isn't cluttered. */
  handles(px) {
    return px.length >= 2 ? [px[0], px[px.length - 1]] : px;
  }

  hitHandle() { return -1; }   // dragging a freehand stroke always moves the whole stroke

  render(scope, px) {
    if (px.length < 2) return;
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const col = this.color();
    c.save();
    c.strokeStyle = col;
    c.lineWidth = Math.max(1, Math.round(this.lineWidth() * vr));
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(px[0].x * hr, px[0].y * vr);
    for (let i = 1; i < px.length; i++) c.lineTo(px[i].x * hr, px[i].y * vr);
    c.stroke();
    c.restore();

    if (this.selected) {
      strokeHandle(scope, px[0], col);
      strokeHandle(scope, px[px.length - 1], col);
    }
  }
}
