// XABCD Harmonic Pattern: 5 anchors [X, A, B, C, D].
// Draws shaded XAB and BCD wings, dashed XB / AC / BD / XD ratio legs,
// and vertex badges (X, A, B, C, D) with retracement ratios.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';

const LABELS = ['X', 'A', 'B', 'C', 'D'];
const DEFAULT_COLOR = '#2962ff';
const FILL_ALPHA = 0.14;

function ratioTxt(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return '';
  return (Math.abs(num / den)).toFixed(3);
}

export class XABCD extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'xabcd', points, style });
  }

  static get POINTS() { return 5; }

  color() { return this.style.color || DEFAULT_COLOR; }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [X, A, B, C, D] = px;
    const [pX, pA, pB, pC, pD] = this.points;
    const col = this.color();
    const w = this.lineWidth();

    // Shaded harmonic triangles: XAB and BCD
    c.save();
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = col;
    for (const tri of [[X, A, B], [B, C, D]]) {
      c.beginPath();
      c.moveTo(tri[0].x * hr, tri[0].y * vr);
      c.lineTo(tri[1].x * hr, tri[1].y * vr);
      c.lineTo(tri[2].x * hr, tri[2].y * vr);
      c.closePath();
      c.fill();
    }
    c.restore();

    // Main legs X-A-B-C-D
    for (let i = 1; i < 5; i++) strokeSegment(scope, px[i - 1], px[i], { color: col, width: w });

    // Dashed harmonic ratio diagonals: XB, AC, BD, XD
    const diags = [
      [X, B, ratioTxt(pB.price - pA.price, pA.price - pX.price)],
      [A, C, ratioTxt(pC.price - pB.price, pB.price - pA.price)],
      [B, D, ratioTxt(pD.price - pC.price, pC.price - pB.price)],
      [X, D, ratioTxt(pD.price - pA.price, pA.price - pX.price)],
    ];
    for (const [p, q, r] of diags) {
      strokeSegment(scope, p, q, { color: col, width: 1, dash: [4, 3] });
      if (r && Math.hypot(q.x - p.x, q.y - p.y) > 28) {
        fillLabel(scope, r, (p.x + q.x) / 2, (p.y + q.y) / 2, { color: '#171a21', textColor: col, size: 10 });
      }
    }

    // Vertex badges
    for (let i = 0; i < 5; i++) {
      const p = px[i];
      const prev = px[Math.max(0, i - 1)];
      const above = i === 0 ? p.y <= px[1].y : p.y <= prev.y;
      fillLabel(scope, LABELS[i], p.x, p.y + (above ? -13 : 13), { color: col, size: 11 });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
