// Freehand highlighter: wide semi-transparent brush stroke (default yellow).

import { Brush } from './brush.js';
import { strokeHandle } from './base.js';

const HIGHLIGHT_COLOR = '#e9c46a';
const DEFAULT_ALPHA = 0.35;

export class Highlighter extends Brush {
  constructor({ points, style } = {}) {
    super({ points, style });
    this.kind = 'highlighter';
  }

  color() { return this.style.color || HIGHLIGHT_COLOR; }

  render(scope, px) {
    if (px.length < 2) return;
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const col = this.color();
    c.save();
    c.globalAlpha = this.fillAlpha(DEFAULT_ALPHA);
    c.strokeStyle = col;
    c.lineWidth = Math.max(6, Math.round(this.lineWidth() * 7 * vr));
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
