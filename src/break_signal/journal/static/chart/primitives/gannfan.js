// Gann fan: two anchors. A is the pivot; A→B defines the 1×1 line. The fan draws
// the Gann angles as rays from A — 1×8 … 1×1 … 8×1 — by scaling the 1×1 pixel
// vector: an "N×M" line (N price units per M time units) runs along (M·dx, N·dy).

import { DrawingPrimitive, HIT_PX, distanceToSegment, rayToEdge, strokeSegment, strokeHandle } from './base.js';

// [price, time] factors; [1,1] is the 45° 1×1 line.
const ANGLES = [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]];
const FAN_COLOR = '#e9c46a';

export class GannFan extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'gannfan', points, style });
    this._size = null;
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || FAN_COLOR; }

  /** The nine rays as [A, edge] pixel pairs, A→B being the 1×1. */
  _rays(px) {
    const [a, b] = px;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return ANGLES.map(([n, m]) => [a, rayToEdge(a, { x: m * dx, y: n * dy }, this._size)]);
  }

  segments(px) { return this._rays(px); }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    return this._rays(px).some(([p, q]) => distanceToSegment(x, y, p.x, p.y, q.x, q.y) <= HIT_PX);
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const rays = this._rays(px);
    rays.forEach(([p, q], i) => {
      // The 1×1 (index 4) is the reference line — draw it a touch heavier.
      strokeSegment(scope, p, q, { color: this.color(), width: i === 4 ? 2 : 1 });
    });
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
