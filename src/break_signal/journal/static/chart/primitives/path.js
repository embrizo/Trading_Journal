// Multi-point Path / Polyline: click-click to add vertices, double-click or
// press Enter to finish. Draws connected segments with an arrowhead at the tip.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const HEAD_LEN = 11;
const HEAD_ANGLE = Math.PI / 6;

export class Path extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'path', points, style });
  }

  static get POINTS() { return 2; }
  static get POLYLINE() { return true; }

  render(scope, px) {
    if (px.length < 2) return;
    const col = this.color();
    const w = this.lineWidth();
    for (let i = 1; i < px.length; i++) {
      strokeSegment(scope, px[i - 1], px[i], { color: col, width: w });
    }
    // Arrowhead on the final segment
    const a = px[px.length - 2];
    const b = px[px.length - 1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (Math.hypot(b.x - a.x, b.y - a.y) > 4) {
      for (const side of [-1, 1]) {
        const tip = {
          x: b.x - HEAD_LEN * Math.cos(ang + side * HEAD_ANGLE),
          y: b.y - HEAD_LEN * Math.sin(ang + side * HEAD_ANGLE),
        };
        strokeSegment(scope, b, tip, { color: col, width: w });
      }
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
