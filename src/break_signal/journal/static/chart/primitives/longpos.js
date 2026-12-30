// Long Position (and shared Long/Short position renderer):
// 3 anchors — [0] Entry (left edge + entry price), [1] Target (TP price + right edge),
// [2] Stop (SL price). Draws TradingView-style green profit zone + red loss zone
// with Target %, Stop %, and Risk:Reward ratio chips.

import { DrawingPrimitive, strokeSegment, strokeHandle, fillLabel } from './base.js';
import { priceDecimals, fmt, pctChange } from '../format.js';

const TP_COLOR = '#2a9d8f';
const SL_COLOR = '#e63946';
const ENTRY_COLOR = '#8b91a0';
const DEFAULT_FILL_ALPHA = 0.22;

function boxSpan(px) {
  const [e, tp, sl] = px;
  const x0 = Math.min(e.x, tp.x, sl.x);
  const x1 = Math.max(e.x, tp.x, sl.x);
  return { x0, x1: Math.abs(x1 - x0) < 2 ? x0 + 60 : x1 };
}

export function renderPositionBox(prim, scope, px, isLong) {
  const { context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const [e, tp, sl] = px;
  const [pe, ptp, psl] = prim.points;
  const { x0, x1 } = boxSpan(px);
  const w = (x1 - x0) * hr;
  const alpha = prim.fillAlpha(DEFAULT_FILL_ALPHA);
  const tpCol = prim.style.color || TP_COLOR;
  const slCol = SL_COLOR;

  // Profit (TP) zone
  const tpTop = Math.min(e.y, tp.y) * vr;
  const tpH = Math.abs(tp.y - e.y) * vr;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = tpCol;
  c.fillRect(x0 * hr, tpTop, w, tpH);
  c.restore();

  // Loss (SL) zone
  const slTop = Math.min(e.y, sl.y) * vr;
  const slH = Math.abs(sl.y - e.y) * vr;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = slCol;
  c.fillRect(x0 * hr, slTop, w, slH);
  c.restore();

  // Horizontal borders: TP, Entry, SL
  const lw = prim.lineWidth();
  strokeSegment(scope, { x: x0, y: tp.y }, { x: x1, y: tp.y }, { color: tpCol, width: lw });
  strokeSegment(scope, { x: x0, y: e.y }, { x: x1, y: e.y }, { color: ENTRY_COLOR, width: Math.max(1, lw) });
  strokeSegment(scope, { x: x0, y: sl.y }, { x: x1, y: sl.y }, { color: slCol, width: lw });

  // Readout labels
  const dec = priceDecimals(pe.price);
  const tpPct = pctChange(pe.price, ptp.price);
  const slPct = pctChange(pe.price, psl.price);
  const reward = isLong ? (ptp.price - pe.price) : (pe.price - ptp.price);
  const risk = isLong ? (pe.price - psl.price) : (psl.price - pe.price);
  const rr = risk > 0 && reward > 0 ? reward / risk : null;
  const midX = (x0 + x1) / 2;

  const tpTxt = `Target ${fmt(ptp.price, dec)} (${tpPct == null ? '–' : `${tpPct >= 0 ? '+' : ''}${fmt(tpPct, 2)}%`})`;
  const slTxt = `Stop ${fmt(psl.price, dec)} (${slPct == null ? '–' : `${slPct >= 0 ? '+' : ''}${fmt(slPct, 2)}%`})`;
  const rrTxt = `${isLong ? 'LONG' : 'SHORT'} · R:R ${rr == null ? '–' : fmt(rr, 2)}`;

  fillLabel(scope, tpTxt, midX, tp.y + (tp.y <= e.y ? -14 : 14), { color: tpCol, size: 11 });
  fillLabel(scope, slTxt, midX, sl.y + (sl.y >= e.y ? 14 : -14), { color: slCol, size: 11 });
  fillLabel(scope, rrTxt, midX, e.y, { color: '#262a33', size: 11 });

  if (prim.selected) {
    for (const p of px) strokeHandle(scope, p, tpCol);
  }
}

export class LongPosition extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'longpos', points, style });
  }

  static get POINTS() { return 3; }

  color() { return this.style.color || TP_COLOR; }

  segments(px) {
    const [e, tp, sl] = px;
    const { x0, x1 } = boxSpan(px);
    const yMin = Math.min(e.y, tp.y, sl.y);
    const yMax = Math.max(e.y, tp.y, sl.y);
    return [
      [{ x: x0, y: tp.y }, { x: x1, y: tp.y }],
      [{ x: x0, y: e.y }, { x: x1, y: e.y }],
      [{ x: x0, y: sl.y }, { x: x1, y: sl.y }],
      [{ x: x0, y: yMin }, { x: x0, y: yMax }],
      [{ x: x1, y: yMin }, { x: x1, y: yMax }],
    ];
  }

  render(scope, px) {
    renderPositionBox(this, scope, px, true);
  }
}
