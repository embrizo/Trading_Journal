// A single-anchor vertical line: drawn across the full height of the pane at the
// anchor's time. The mirror of HLine — its `price` is kept only so the drawing
// has a point in data space; it never affects where the line is drawn.

import { DrawingPrimitive, HIT_PX, strokeSegment, strokeHandle } from './base.js';

const VLINE_COLOR = '#a78bfa';

export class VLine extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'vline', points, style });
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || VLINE_COLOR; }

  /** Full pane height, so the pointer grabs the line anywhere down its column —
   *  but no further than the line is actually drawn. */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this._size && y > this._size.height) return false;
    return Math.abs(x - px[0].x) <= HIT_PX;
  }

  /** A time marker only ever moves in time; the anchor's price stays put. */
  moveBy(dTs) {
    super.moveBy(dTs, 0);
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const x = px[0].x;
    strokeSegment(scope, { x, y: 0 }, { x, y: scope.mediaSize.height },
                  { color: this.color(), width: this.lineWidth() });
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}
