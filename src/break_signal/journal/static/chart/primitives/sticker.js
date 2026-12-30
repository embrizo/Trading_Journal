// Sticker / Icon marker: 1-anchor emoji stamp on the chart (🎯, 🚀, ⚠️, ✅, ❌, …).
// Icon is stored in style.icon and can be picked before or after placement.

import { DrawingPrimitive, strokeHandle, HIT_PX } from './base.js';

export const STICKERS = ['🎯', '🚀', '⚠️', '✅', '❌', '🔥', '👀', '💰', '💎', '🛑'];

export class Sticker extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'sticker', points, style });
  }

  static get POINTS() { return 1; }

  icon() { return String(this.style.icon || STICKERS[0]); }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px || !px.length) return false;
    return Math.hypot(x - px[0].x, y - px[0].y) <= 14 + HIT_PX;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const size = (18 + this.lineWidth() * 3) * vr;
    c.save();
    c.font = `${size}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(this.icon(), px[0].x * hr, px[0].y * vr);
    c.restore();

    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}
