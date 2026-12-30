// A three-anchor parallel channel: anchors A and B define the base line, the
// third anchor C the parallel copy. The copy runs through C with the same A→B
// direction, and the band between the two lines is washed with the colour.
//
// This is the first three-anchor drawing; the pointer state machine in main.js
// places it by arity (store.anchors(kind) === 3), no shape-specific wiring.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const FILL_ALPHA = 0.10;

export class Channel extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'channel', points, style });
  }

  static get POINTS() { return 3; }

  /** The parallel copy's far end: C carried along the A→B pixel vector. */
  _copyEnd([a, b, c]) {
    return { x: c.x + (b.x - a.x), y: c.y + (b.y - a.y) };
  }

  /** Both rails, so the border — not the fill — is what the pointer grabs. */
  segments(px) {
    const [a, b, c] = px;
    return [[a, b], [c, this._copyEnd(px)]];
  }

  render(scope, px) {
    const color = this.color();
    const width = this.lineWidth();
    const [a, b, c] = px;
    const c2 = this._copyEnd(px);
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    // The parallelogram A → B → C2 → C, washed under the two rails.
    ctx.save();
    ctx.globalAlpha = this.fillAlpha(FILL_ALPHA);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a.x * hr, a.y * vr);
    ctx.lineTo(b.x * hr, b.y * vr);
    ctx.lineTo(c2.x * hr, c2.y * vr);
    ctx.lineTo(c.x * hr, c.y * vr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    strokeSegment(scope, a, b, { color, width });
    strokeSegment(scope, c, c2, { color, width });
    if (this.selected) for (const p of px) strokeHandle(scope, p, color);
  }
}
