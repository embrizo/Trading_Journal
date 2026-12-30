// Head & Shoulders Pattern: 7 anchors [Start, Left Shoulder, Neck1, Head, Neck2, Right Shoulder, End].
// Draws shaded shoulders + head, dashed neckline through Neck1→Neck2, and LS / H / RS badges.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';

const DEFAULT_COLOR = '#e9c46a';
const FILL_ALPHA = 0.14;

export class HeadShoulders extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'headshoulders', points, style });
  }

  static get POINTS() { return 7; }

  color() { return this.style.color || DEFAULT_COLOR; }

  _neckline(px) {
    const n1 = px[2];
    const n2 = px[4];
    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    return [
      { x: n1.x - dx * 0.35, y: n1.y - dy * 0.35 },
      { x: n2.x + dx * 0.35, y: n2.y + dy * 0.35 },
    ];
  }

  segments(px) {
    return [...super.segments(px), this._neckline(px)];
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [p0, ls, n1, hd, n2, rs, p6] = px;
    const col = this.color();
    const w = this.lineWidth();

    // Shaded lobes: left shoulder, head, right shoulder
    c.save();
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = col;
    for (const tri of [[p0, ls, n1], [n1, hd, n2], [n2, rs, p6]]) {
      c.beginPath();
      c.moveTo(tri[0].x * hr, tri[0].y * vr);
      c.lineTo(tri[1].x * hr, tri[1].y * vr);
      c.lineTo(tri[2].x * hr, tri[2].y * vr);
      c.closePath();
      c.fill();
    }
    c.restore();

    for (let i = 1; i < 7; i++) strokeSegment(scope, px[i - 1], px[i], { color: col, width: w });

    // Neckline extending slightly past both neckline pivots
    const [extA, extB] = this._neckline(px);
    strokeSegment(scope, extA, extB, { color: col, width: Math.max(1, w), dash: [5, 4] });

    // Peak badges
    const peaks = [[ls, 'Left Shoulder'], [hd, 'Head'], [rs, 'Right Shoulder']];
    for (const [p, label] of peaks) {
      const above = p.y <= (n1.y + n2.y) / 2;
      fillLabel(scope, label, p.x, p.y + (above ? -14 : 14), { color: col, textColor: '#0f1115', size: 10 });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
