// A two-anchor arrow: the trendline segment plus a filled-angle head at the
// second anchor. Hit testing and dragging are the base class's anchor chain.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const HEAD_PX = 11;                  // arrowhead length in media pixels
const SPREAD = Math.PI / 7;          // half-angle of the head

export class Arrow extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'arrow', points, style });
  }

  static get POINTS() { return 2; }

  render(scope, px) {
    const color = this.color();
    const width = this.lineWidth();
    const [a, b] = px;
    strokeSegment(scope, a, b, { color, width });
    // The head points along a→b; nothing to draw for a zero-length arrow.
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (Number.isFinite(ang) && (a.x !== b.x || a.y !== b.y)) {
      const wing = (d) => ({ x: b.x - HEAD_PX * Math.cos(ang + d), y: b.y - HEAD_PX * Math.sin(ang + d) });
      strokeSegment(scope, b, wing(-SPREAD), { color, width });
      strokeSegment(scope, b, wing(SPREAD), { color, width });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, color);
  }
}
