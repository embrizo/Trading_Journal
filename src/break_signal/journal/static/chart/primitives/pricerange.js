// Price Range: a 2-anchor shaded box focused on vertical price change (Δ and %),
// with horizontal top/bottom caps, center vertical arrow, and a rounded readout chip.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';
import { RANGE_UP_COLOR, RANGE_DOWN_COLOR } from './measure.js';
import { priceDecimals, fmt, pctChange } from '../format.js';

const DEFAULT_FILL_ALPHA = 0.16;

export class PriceRange extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'pricerange', points, style });
  }

  static get POINTS() { return 2; }

  color() {
    if (this.style.color) return this.style.color;
    const [a, b] = this.points;
    if (a && b && b.price < a.price) return RANGE_DOWN_COLOR;
    return RANGE_UP_COLOR;
  }

  segments([a, b]) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    const midX = (a.x + b.x) / 2;
    return [[a, tr], [tr, b], [b, bl], [bl, a], [{ x: midX, y: a.y }, { x: midX, y: b.y }]];
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const up = b.y <= a.y;
    const col = this.color();
    const x = Math.min(a.x, b.x) * hr;
    const y = Math.min(a.y, b.y) * vr;
    const w = Math.abs(b.x - a.x) * hr;
    const h = Math.abs(b.y - a.y) * vr;

    c.save();
    c.globalAlpha = this.fillAlpha(DEFAULT_FILL_ALPHA);
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
    c.restore();

    const lw = this.lineWidth();
    strokeSegment(scope, { x: a.x, y: a.y }, { x: b.x, y: a.y }, { color: col, width: lw });
    strokeSegment(scope, { x: a.x, y: b.y }, { x: b.x, y: b.y }, { color: col, width: lw });
    const midX = (a.x + b.x) / 2;
    strokeSegment(scope, { x: midX, y: a.y }, { x: midX, y: b.y }, { color: col, width: lw });

    const [pa, pb] = this.points;
    const delta = pb.price - pa.price;
    const pct = pctChange(pa.price, pb.price);
    const sign = delta > 0 ? '+' : '';
    const d = fmt(delta, priceDecimals(Math.abs(delta) || pa.price));
    const p = pct === null ? 'n/a' : `${sign}${fmt(pct, 2)}%`;
    fillLabel(scope, `${sign}${d} (${p})`, midX, up ? Math.min(a.y, b.y) - 14 : Math.max(a.y, b.y) + 14, { color: col });

    if (this.selected) for (const pt of px) strokeHandle(scope, pt, col);
  }
}
