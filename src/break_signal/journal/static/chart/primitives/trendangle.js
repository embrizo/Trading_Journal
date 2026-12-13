// A trend angle: a two-anchor trendline with just its screen angle on a chip near
// the start. The angle is pixel geometry recomputed each render (atan2 of the
// projected anchors), an on-canvas readout like Measure's — not a journal metric,
// so it stays in JS (see infoline.js for the CLAUDE.md note).

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';

export class TrendAngle extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'trendangle', points, style });
  }

  static get POINTS() { return 2; }

  render(scope, px) {
    const [a, b] = px;
    const color = this.color();
    strokeSegment(scope, a, b, { color, width: this.lineWidth() });
    if (this.selected) for (const p of px) strokeHandle(scope, p, color);
    const ang = Math.round(Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI);
    fillLabel(scope, `${ang}°`, a.x + 26, a.y - 12, { color });
  }
}
