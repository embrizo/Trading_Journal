// Elliott Impulse Wave (12345): 6 anchors [0, 1, 2, 3, 4, 5] with numbered
// wave badges at each pivot.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';

const LABELS = ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'];
const DEFAULT_COLOR = '#f4a261';

export class Elliott extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'elliott', points, style });
  }

  static get POINTS() { return 6; }

  color() { return this.style.color || DEFAULT_COLOR; }

  render(scope, px) {
    const col = this.color();
    const w = this.lineWidth();
    for (let i = 1; i < 6; i++) strokeSegment(scope, px[i - 1], px[i], { color: col, width: w });
    for (let i = 0; i < 6; i++) {
      const p = px[i];
      const ref = i === 0 ? px[1] : px[i - 1];
      fillLabel(scope, LABELS[i], p.x, p.y + (p.y <= ref.y ? -13 : 13), { color: col, textColor: '#0f1115', size: 10 });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
