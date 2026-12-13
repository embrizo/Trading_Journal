// A cross line: a full-width horizontal line and a full-height vertical line
// through one anchor — TradingView's "cross line". One anchor in data space; the
// two strokes span the whole pane, like HLine and VLine combined.

import { DrawingPrimitive, HIT_PX, strokeSegment, strokeHandle } from './base.js';

const CROSS_COLOR = '#a78bfa';

export class CrossLine extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'crossline', points, style });
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || CROSS_COLOR; }

  /** Grabbable anywhere along either stroke, inside the pane. */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this._size && (x > this._size.width || y > this._size.height)) return false;
    return Math.abs(y - px[0].y) <= HIT_PX || Math.abs(x - px[0].x) <= HIT_PX;
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const { x, y } = px[0];
    const { width: w, height: h } = scope.mediaSize;
    const style = { color: this.color(), width: this.lineWidth() };
    strokeSegment(scope, { x: 0, y }, { x: w, y }, style);
    strokeSegment(scope, { x, y: 0 }, { x, y: h }, style);
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}
