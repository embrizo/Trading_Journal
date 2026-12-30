// Cycle Lines: 2 anchors set the base period Δx; repeats vertical lines at
// equal intervals across the visible chart pane.

import { DrawingPrimitive, strokeSegment, strokeHandle } from './base.js';

const DEFAULT_COLOR = '#4cc9f0';
const MAX_LINES = 60;

export class CycleLines extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'cyclelines', points, style });
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || DEFAULT_COLOR; }

  _xs([a, b], width) {
    const step = Math.abs(b.x - a.x);
    if (step < 4) return [a.x];
    const start = Math.min(a.x, b.x);
    // Align to the first cycle line in or just before the visible viewport [0, width]
    const first = start + Math.ceil(-start / step) * step;
    const out = [];
    for (let x = first - step, n = 0; x <= width + step && n < MAX_LINES; x += step, n++) out.push(x);
    return out;
  }

  segments(px) {
    const pane = this._ctx && this._ctx.chart.panes()[0];
    const h = pane && typeof pane.getHeight === 'function' ? pane.getHeight() : 1000;
    const w = this._ctx ? this._ctx.chart.timeScale().width() : 2000;
    return this._xs(px, w).map(x => [{ x, y: 0 }, { x, y: h }]);
  }

  render(scope, px) {
    const { mediaSize } = scope;
    const col = this.color();
    const w = this.lineWidth();
    const h = mediaSize.height;
    for (const x of this._xs(px, mediaSize.width)) {
      strokeSegment(scope, { x, y: 0 }, { x, y: h }, { color: col, width: w, dash: [4, 4] });
    }
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
