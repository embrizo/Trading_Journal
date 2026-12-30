// A price/time box between two corners: a 12% wash of the colour inside, the
// border stroked on top. The two stored anchors are the draggable corners.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const FILL_ALPHA = 0.12;

export class Rect extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'rect', points, style });
  }

  static get POINTS() { return 2; }

  /** The four edges, so the border — not the diagonal — is what is grabbed. */
  segments([a, b]) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    return [[a, tr], [tr, b], [b, bl], [bl, a]];
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const x = Math.min(a.x, b.x) * hr;
    const y = Math.min(a.y, b.y) * vr;
    const w = Math.abs(b.x - a.x) * hr;
    const h = Math.abs(b.y - a.y) * vr;
    c.save();
    c.globalAlpha = this.fillAlpha(FILL_ALPHA);
    c.fillStyle = this.color();
    c.fillRect(x, y, w, h);
    c.restore();
    for (const [p, q] of this.segments(px)) {
      strokeSegment(scope, p, q, { color: this.color(), width: this.lineWidth() });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, this.color());
  }
}
