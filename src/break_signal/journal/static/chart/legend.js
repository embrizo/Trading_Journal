// The OHLC legend and indicator badge. Reads the crosshair; writes three DOM nodes.

import { priceDecimals, fmt, pctChange } from './format.js';

const UP = '#2a9d8f';
const DN = '#e76f51';

/** Wire the crosshair to the legend.
 *
 * `els` = `{ohlc, badge}` DOM nodes (the symbol stays in the page's header line). Returns `{update(bar, prev), setBadge(text)}`.
 * `update` pins a bar (and its predecessor, for the change figure); the legend falls
 * back to the last pinned bar whenever the pointer is off the chart, as TradingView does.
 */
export function attachLegend({ chart, price, els }) {
  let last = null;      // {bar, prev} for the newest candle — what the legend holds when idle
  let prevOf = null;    // time -> previous candle, set by setCandles

  function render(bar, prev) {
    if (!bar) { els.ohlc.textContent = ''; return; }
    const d = priceDecimals(bar.close);
    const chg = prev ? bar.close - prev.close : null;
    const pct = prev ? pctChange(prev.close, bar.close) : null;
    const col = chg == null ? '' : (chg >= 0 ? UP : DN);
    const sign = chg != null && chg >= 0 ? '+' : '';
    const val = (k, x) => `<span class="k">${k}</span><span class="v" style="color:${col}">${fmt(x, d)}</span>`;
    els.ohlc.innerHTML = [val('O', bar.open), val('H', bar.high), val('L', bar.low), val('C', bar.close)].join('')
      + (chg == null ? '' : `<span class="v" style="color:${col}">${sign}${fmt(chg, d)} (${sign}${fmt(pct, 2)}%)</span>`);
  }

  function update(bar, prev) {
    last = { bar, prev };
    render(bar, prev);
  }

  function setBadge(text) { els.badge.textContent = text || ''; }

  // `param.time` is undefined once the pointer leaves the chart: hold the last bar.
  // Bars are looked up by time, so the previous bar comes from the candle list.
  chart.subscribeCrosshairMove((param) => {
    const bar = param.time !== undefined && param.seriesData ? param.seriesData.get(price) : null;
    if (!bar || bar.open === undefined) {
      if (last) render(last.bar, last.prev);
      return;
    }
    const prev = prevOf ? prevOf(param.time) : null;
    render(bar, prev);
  });

  /** Give the legend the candle list so a hovered bar can find its predecessor. */
  function setCandles(candles) {
    const idx = new Map(candles.map((c, i) => [c.time, i]));
    prevOf = (t) => { const i = idx.get(t); return i > 0 ? candles[i - 1] : null; };
    const n = candles.length;
    if (n) update(candles[n - 1], n > 1 ? candles[n - 2] : null);
    else { last = null; render(null); }
  }

  return { update, setBadge, setCandles };
}
