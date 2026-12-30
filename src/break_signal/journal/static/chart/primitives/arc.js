// Arc / Curve: 3 anchors — [0] start, [1] end, [2] control peak (quadratic Bézier
// curve passing near [2] with optional subtle fill between curve and chord).

import { DrawingPrimitive, strokeHandle, distanceToSegment, HIT_PX } from './base.js';

const FILL_ALPHA = 0.10;

function curvePoints([a, b, ctrl], steps = 20) {
  // Compute quadratic control point Q so the curve passes directly through `ctrl` at t=0.5
  const qx = 2 * ctrl.x - 0.5 * (a.x + b.x);
  const qy = 2 * ctrl.y - 0.5 * (a.y + b.y);
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * a.x + 2 * u * t * qx + t * t * b.x,
      y: u * u * a.y + 2 * u * t * qy + t * t * b.y,
    });
  }
  return { qx, qy, pts: out };
}

export class Arc extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'arc', points, style });
  }

  static get POINTS() { return 3; }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px || px.length < 3) return false;
    if (this.hitHandle(x, y) >= 0) return true;
    const { pts } = curvePoints(px, 18);
    for (let i = 1; i < pts.length; i++) {
      if (distanceToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= HIT_PX) return true;
    }
    return false;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const { qx, qy } = curvePoints(px, 1);
    const col = this.color();

    c.save();
    c.beginPath();
    c.moveTo(a.x * hr, a.y * vr);
    c.quadraticCurveTo(qx * hr, qy * vr, b.x * hr, b.y * vr);
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = col;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = col;
    c.lineWidth = Math.max(1, Math.round(this.lineWidth() * vr));
    c.stroke();
    c.restore();

    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
