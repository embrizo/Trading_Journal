// Andrews' pitchfork: three anchors. A is the handle; B and C are the two prongs.
// The median runs from A through the midpoint of B–C; the upper and lower lines
// run parallel to the median through B and C. All three extend to the pane edge.

import { DrawingPrimitive, HIT_PX, distanceToSegment, rayToEdge, strokeSegment, strokeHandle } from './base.js';

const FORK_COLOR = '#2a9d8f';

export class Pitchfork extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'pitchfork', points, style });
    this._size = null;
  }

  static get POINTS() { return 3; }

  color() { return this.style.color || FORK_COLOR; }

  /** Start/end pixel pairs for the median and the two parallel prongs. */
  _lines(px) {
    const [a, b, c] = px;
    const mid = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const dir = { x: mid.x - a.x, y: mid.y - a.y };
    return [
      [a, rayToEdge(a, dir, this._size)],      // median
      [b, rayToEdge(b, dir, this._size)],      // upper prong
      [c, rayToEdge(c, dir, this._size)],      // lower prong
      [b, c],                                  // the base between the prongs
    ];
  }

  segments(px) { return this._lines(px); }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    return this._lines(px).some(([p, q]) => distanceToSegment(x, y, p.x, p.y, q.x, q.y) <= HIT_PX);
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const w = this.lineWidth();
    for (const [p, q] of this._lines(px)) strokeSegment(scope, p, q, { color: this.color(), width: w });
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
