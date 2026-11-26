// A text note pinned to one anchor. Its string lives in `style.text`, so it
// persists through the same drawings row as every other shape.

import { DrawingPrimitive, HIT_PX, strokeHandle } from './base.js';

const NOTE_COLOR = '#e9c46a';
const FONT_PX = 14;

export class TextNote extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'text', points, style });
    this._box = null;                // media-pixel bounds from the last render
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || NOTE_COLOR; }

  /** Ask for the note's string; null when it is cancelled or left blank. */
  static ask() {
    const s = prompt('Text for this note:');
    const text = s == null ? '' : s.trim();
    return text || null;
  }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    const b = this._box || { x: px[0].x, y: px[0].y, w: 0, h: 0 };
    return x >= b.x - HIT_PX && x <= b.x + b.w + HIT_PX
        && y >= b.y - HIT_PX && y <= b.y + b.h + HIT_PX;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const text = this.style.text || '';
    c.save();
    c.fillStyle = this.color();
    c.font = `${FONT_PX * vr}px sans-serif`;
    c.textAlign = 'left';
    c.textBaseline = 'bottom';
    c.fillText(text, px[0].x * hr, px[0].y * vr);
    this._box = { x: px[0].x, y: px[0].y - FONT_PX, w: c.measureText(text).width / hr, h: FONT_PX };
    c.restore();
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}
