// Persistent Date & Price Range measurement tool (วัดเปอร์เซ็นต์):
// stays on the chart, persists via /api/drawings, supports dragging corners or
// body, undo/redo, and custom color / line width / fill opacity. When no custom
// color is set, automatically uses TradingView Blue (up) / Red (down).

import { DrawingPrimitive } from './base.js';
import { renderRangeBox, RANGE_UP_COLOR, RANGE_DOWN_COLOR } from './measure.js';

const DEFAULT_FILL_ALPHA = 0.16;

export class DatePriceRange extends DrawingPrimitive {
  constructor({ points, style, getCandles } = {}) {
    super({ kind: 'datepricerange', points, style });
    this._getCandles = getCandles || null;
  }

  static get POINTS() { return 2; }

  /** When no custom colour is chosen, follow the move direction (blue up / red down). */
  color() {
    if (this.style.color) return this.style.color;
    const [a, b] = this.points;
    if (a && b && b.price < a.price) return RANGE_DOWN_COLOR;
    return RANGE_UP_COLOR;
  }

  /** Four edges + inner crosshair so the range box is easy to select and drag. */
  segments([a, b]) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    return [
      [a, tr], [tr, b], [b, bl], [bl, a],
      [{ x: midX, y: a.y }, { x: midX, y: b.y }],
      [{ x: a.x, y: midY }, { x: b.x, y: midY }],
    ];
  }

  render(scope, px) {
    const candles = this._getCandles ? this._getCandles() : null;
    renderRangeBox(this, scope, px, {
      color: this.style.color || null,
      fillAlpha: this.fillAlpha(DEFAULT_FILL_ALPHA),
      lineWidth: this.lineWidth(),
      candles,
      selected: this.selected,
    });
  }
}
