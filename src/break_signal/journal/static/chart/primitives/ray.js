// A ray: anchored at A, passing through B, and running on to the pane edge. The
// grabbable geometry reaches the edge too, and segments() is never told the pane
// size, so hitTest() is overridden wholesale, the way HLine does it.

import { DrawingPrimitive, HIT_PX, distanceToSegment, strokeSegment, strokeHandle } from './base.js';

const FAR_PX = 100000;               // stands in for the pane edge before the first paint

export class Ray extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'ray', points, style });
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 2; }

  /** Where the ray leaves the pane: A→B carried on to the first edge it meets. */
  far([a, b]) {
    const w = this._size ? this._size.width : FAR_PX;
    const h = this._size ? this._size.height : FAR_PX;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (!dx && !dy) return b;
    const tx = dx ? ((dx > 0 ? w : 0) - a.x) / dx : Infinity;
    const ty = dy ? ((dy > 0 ? h : 0) - a.y) / dy : Infinity;
    const t = Math.min(tx, ty);
    return { x: a.x + dx * t, y: a.y + dy * t };
  }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    const e = this.far(px);
    return distanceToSegment(x, y, px[0].x, px[0].y, e.x, e.y) <= HIT_PX;
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    strokeSegment(scope, px[0], this.far(px), { color: this.color(), width: this.lineWidth() });
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
