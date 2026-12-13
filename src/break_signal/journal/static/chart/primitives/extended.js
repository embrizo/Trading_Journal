// An extended line: the A→B segment carried on past BOTH ends to the pane edges,
// so it reads as an infinite trendline. Like Ray, the grabbable geometry reaches
// the edges, so hitTest() is overridden and the pane size is remembered from render.

import { DrawingPrimitive, HIT_PX, distanceToSegment, rayToEdge,
         strokeSegment, strokeHandle } from './base.js';

export class Extended extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'extended', points, style });
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 2; }

  /** Both edge points of the infinite line through A and B. */
  ends([a, b]) {
    const dir = { x: b.x - a.x, y: b.y - a.y };
    const fwd = rayToEdge(a, dir, this._size);
    const back = rayToEdge(a, { x: -dir.x, y: -dir.y }, this._size);
    return [back, fwd];
  }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    const [back, fwd] = this.ends(px);
    return distanceToSegment(x, y, back.x, back.y, fwd.x, fwd.y) <= HIT_PX;
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const [back, fwd] = this.ends(px);
    strokeSegment(scope, back, fwd, { color: this.color(), width: this.lineWidth() });
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
