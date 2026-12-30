// Forecast: 2-anchor target projection (entry → target) with shaded zone,
// target price, % change, and elapsed duration badge.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';
import { priceDecimals, fmt, pctChange, formatDuration } from '../format.js';

const UP_COLOR = '#2a9d8f';
const DOWN_COLOR = '#e63946';
const DEFAULT_FILL_ALPHA = 0.14;

export class Forecast extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'forecast', points, style });
  }

  static get POINTS() { return 2; }

  color() {
    if (this.style.color) return this.style.color;
    const [a, b] = this.points;
    return a && b && b.price < a.price ? DOWN_COLOR : UP_COLOR;
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const [pa, pb] = this.points;
    const col = this.color();
    const lw = this.lineWidth();

    // Shaded forecast rectangle
    c.save();
    c.globalAlpha = this.fillAlpha(DEFAULT_FILL_ALPHA);
    c.fillStyle = col;
    c.fillRect(Math.min(a.x, b.x) * hr, Math.min(a.y, b.y) * vr,
               Math.abs(b.x - a.x) * hr, Math.abs(b.y - a.y) * vr);
    c.restore();

    // Entry → target projection line + dashed target level
    strokeSegment(scope, a, b, { color: col, width: lw });
    strokeSegment(scope, { x: a.x, y: b.y }, b, { color: col, width: 1, dash: [4, 3] });

    const pct = pctChange(pa.price, pb.price);
    const dur = formatDuration(Math.abs(pb.ts - pa.ts));
    const pTxt = pct == null ? '' : ` (${pct >= 0 ? '+' : ''}${fmt(pct, 2)}%)`;
    const label = `Target ${fmt(pb.price, priceDecimals(pb.price))}${pTxt}${dur ? ` · ${dur}` : ''}`;
    fillLabel(scope, label, (a.x + b.x) / 2, b.y + (b.y <= a.y ? -14 : 14), { color: col, size: 11 });

    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
