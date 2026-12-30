// Callout: 2 anchors — [0] target point on the chart, [1] floating text bubble
// connected by a leader line.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel, HIT_PX } from './base.js';

const DEFAULT_COLOR = '#2962ff';

export class Callout extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'callout', points, style });
  }

  static get POINTS() { return 2; }

  static ask(initial = '') {
    const t = window.prompt('Callout text:', initial);
    return t == null ? null : t.trim();
  }

  color() { return this.style.color || DEFAULT_COLOR; }

  text() { return String(this.style.text || 'Note'); }

  hitTest(x, y) {
    if (super.hitTest(x, y)) return true;
    const px = this.pixels();
    if (!px || px.length < 2) return false;
    // Allow clicking anywhere on the bubble near anchor [1]
    const b = px[1];
    const halfW = Math.max(24, this.text().length * 4.2);
    return Math.abs(x - b.x) <= halfW + HIT_PX && Math.abs(y - b.y) <= 14 + HIT_PX;
  }

  render(scope, px) {
    const [tip, box] = px;
    const col = this.color();
    strokeSegment(scope, tip, box, { color: col, width: this.lineWidth() });
    // Small dot at the pointer tip
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    c.save();
    c.fillStyle = col;
    c.beginPath();
    c.arc(tip.x * hr, tip.y * vr, 3 * hr, 0, Math.PI * 2);
    c.fill();
    c.restore();

    fillLabel(scope, this.text(), box.x, box.y, { color: col, size: 12 });
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
