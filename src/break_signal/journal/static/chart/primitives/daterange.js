// Date Range: 2-anchor shaded time band showing bar count, elapsed duration,
// and cumulative volume across the spanned candles.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';
import { msToSec, formatDuration, formatVolume } from '../format.js';

const DEFAULT_COLOR = '#2962ff';
const DEFAULT_FILL_ALPHA = 0.14;

export class DateRange extends DrawingPrimitive {
  constructor({ points, style, getCandles } = {}) {
    super({ kind: 'daterange', points, style });
    this._getCandles = getCandles || null;
  }

  static get POINTS() { return 2; }

  color() { return this.style.color || DEFAULT_COLOR; }

  segments([a, b]) {
    const tr = { x: b.x, y: a.y };
    const bl = { x: a.x, y: b.y };
    const midY = (a.y + b.y) / 2;
    return [[a, tr], [tr, b], [b, bl], [bl, a], [{ x: a.x, y: midY }, { x: b.x, y: midY }]];
  }

  render(scope, px) {
    const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
    const [a, b] = px;
    const [pa, pb] = this.points;
    const col = this.color();
    const lw = this.lineWidth();
    const x = Math.min(a.x, b.x) * hr;
    const y = Math.min(a.y, b.y) * vr;
    const w = Math.abs(b.x - a.x) * hr;
    const h = Math.abs(b.y - a.y) * vr;

    c.save();
    c.globalAlpha = this.fillAlpha(DEFAULT_FILL_ALPHA);
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
    c.restore();

    strokeSegment(scope, { x: a.x, y: a.y }, { x: a.x, y: b.y }, { color: col, width: lw });
    strokeSegment(scope, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { color: col, width: lw });
    const midY = (a.y + b.y) / 2;
    strokeSegment(scope, { x: a.x, y: midY }, { x: b.x, y: midY }, { color: col, width: lw });

    const scale = this._ctx.chart.timeScale();
    const l0 = scale.coordinateToLogical(a.x);
    const l1 = scale.coordinateToLogical(b.x);
    const bars = l0 === null || l1 === null ? null : Math.round(Math.abs(l1 - l0));
    const dur = formatDuration(Math.abs(pb.ts - pa.ts));
    let txt = `${bars === null ? 'n/a' : bars} bars${dur ? `, ${dur}` : ''}`;

    const candles = this._getCandles ? this._getCandles() : null;
    if (Array.isArray(candles) && candles.length) {
      const lo = msToSec(Math.min(pa.ts, pb.ts));
      const hi = msToSec(Math.max(pa.ts, pb.ts));
      let vol = 0; let n = 0;
      for (const bar of candles) {
        if (bar.time >= lo && bar.time <= hi && Number.isFinite(bar.volume)) { vol += bar.volume; n += 1; }
      }
      if (n > 0) txt += ` · Vol ${formatVolume(vol)}`;
    }

    fillLabel(scope, txt, (a.x + b.x) / 2, Math.max(a.y, b.y) + 14, { color: col, size: 11 });
    if (this.selected) for (const p of px) strokeHandle(scope, p, col);
  }
}
