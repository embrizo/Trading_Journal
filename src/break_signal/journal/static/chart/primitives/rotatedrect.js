// Rotated Rectangle: 3 anchors — A→B sets the base edge (angle + length),
// C sets the perpendicular height of the slanted zone.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const FILL_ALPHA = 0.14;

function corners([a, b, c]) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return [a, b, c, c];
  // Project (c - a) onto the normal of (b - a)
  const nx = -dy;
  const ny = dx;
  const proj = ((c.x - a.x) * nx + (c.y - a.y) * ny) / len2;
  const ox = nx * proj;
  const oy = ny * proj;
  return [a, b, { x: b.x + ox, y: b.y + oy }, { x: a.x + ox, y: a.y + oy }];
}

export class RotatedRect extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'rotatedrect', points, style });
  }

  static get POINTS() { return 3; }

  segments(px) {
    const [p0, p1, p2, p3] = corners(px);
    return [[p0, p1], [p1, p2], [p2, p3], [p3, p0]];
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [p0, p1, p2, p3] = corners(px);
    const col = this.color();
    const w = this.lineWidth();

    c.save();
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(p0.x * hr, p0.y * vr);
    c.lineTo(p1.x * hr, p1.y * vr);
    c.lineTo(p2.x * hr, p2.y * vr);
    c.lineTo(p3.x * hr, p3.y * vr);
    c.closePath();
    c.fill();
    c.restore();

    for (const [p, q] of this.segments(px)) strokeSegment(scope, p, q, { color: col, width: w });
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
