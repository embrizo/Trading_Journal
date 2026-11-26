// The two-anchor line segment — the workhorse drawing. All of its geometry,
// hit testing and dragging is the base class's default anchor-chain behaviour.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

export class Trendline extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'trendline', points, style });
  }

  static get POINTS() { return 2; }

  render(scope, px) {
    strokeSegment(scope, px[0], px[1], { color: this.color(), width: this.lineWidth() });
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
