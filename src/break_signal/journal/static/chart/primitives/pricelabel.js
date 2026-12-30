// Price Label: 1-anchor pill tag pinned at an exact {ts, price}, showing the
// formatted price right on the chart.

import { DrawingPrimitive, strokeHandle, fillLabel, HIT_PX } from './base.js';
import { priceDecimals, fmt } from '../format.js';

const DEFAULT_COLOR = '#2962ff';

export class PriceLabel extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'pricelabel', points, style });
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || DEFAULT_COLOR; }

  hitTest(x, y) {
    const px = this.pixels();
    if (!px || !px.length) return false;
    const p = px[0];
    return Math.abs(x - p.x) <= 44 + HIT_PX && Math.abs(y - p.y) <= 14 + HIT_PX;
  }

  render(scope, px) {
    const p = px[0];
    const price = this.points[0].price;
    const col = this.color();
    const label = fmt(price, priceDecimals(price));
    fillLabel(scope, label, p.x, p.y, { color: col, size: 12 });
    if (this.selected) strokeHandle(scope, p, col);
  }
}
