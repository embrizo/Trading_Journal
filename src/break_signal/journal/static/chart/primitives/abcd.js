// ABCD Pattern: 4 anchors [A, B, C, D] with dashed AC/BD diagonals,
// BC/AB & CD/BC ratios, and A/B/C/D vertex badges.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';

const LABELS = ['A', 'B', 'C', 'D'];
const DEFAULT_COLOR = '#4cc9f0';

function ratioTxt(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return '';
  return (Math.abs(num / den)).toFixed(3);
}

export class ABCD extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'abcd', points, style });
  }

  static get POINTS() { return 4; }

  color() { return this.style.color || DEFAULT_COLOR; }

  render(scope, px) {
    const [A, B, C, D] = px;
    const [pA, pB, pC, pD] = this.points;
    const col = this.color();
    const w = this.lineWidth();

    for (let i = 1; i < 4; i++) strokeSegment(scope, px[i - 1], px[i], { color: col, width: w });

    const diags = [
      [A, C, ratioTxt(pC.price - pB.price, pB.price - pA.price)],
      [B, D, ratioTxt(pD.price - pC.price, pC.price - pB.price)],
    ];
    for (const [p, q, r] of diags) {
      strokeSegment(scope, p, q, { color: col, width: 1, dash: [4, 3] });
      if (r && Math.hypot(q.x - p.x, q.y - p.y) > 28) {
        fillLabel(scope, r, (p.x + q.x) / 2, (p.y + q.y) / 2, { color: '#171a21', textColor: col, size: 10 });
      }
    }

    for (let i = 0; i < 4; i++) {
      const p = px[i];
      const ref = i === 0 ? px[1] : px[i - 1];
      fillLabel(scope, LABELS[i], p.x, p.y + (p.y <= ref.y ? -13 : 13), { color: col, size: 11 });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
