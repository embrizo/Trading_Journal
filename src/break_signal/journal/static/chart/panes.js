// Chart construction. Lightweight Charts v5 only: every series is created with
// chart.addSeries(LC.<SeriesDefinition>, opts, paneIndex). v5 removed the v4
// per-type helper methods, so that call form is the only one that works here.

const CANDLE_OPTS = {
  upColor: '#2a9d8f', downColor: '#e76f51',
  wickUpColor: '#2a9d8f', wickDownColor: '#e76f51',
  borderVisible: false,
};

/** The dashboard's dark theme plus the crosshair and time-scale the chart page wants.
 *
 * A function rather than a const because `crosshair.mode` and the dashed line
 * styles read enums off the UMD global, which only exists once the pinned
 * bundle has loaded.
 */
function chartOpts(LC) {
  const cross = { color: '#8b91a0', width: 1, style: LC.LineStyle.Dashed, labelBackgroundColor: '#262a33' };
  return {
    autoSize: true,
    layout: { background: { color: '#171a21' }, textColor: '#d7dae0' },
    grid: { vertLines: { color: '#262a33' }, horzLines: { color: '#262a33' } },
    crosshair: { mode: LC.CrosshairMode.Normal, vertLine: { ...cross }, horzLine: { ...cross } },
    // rightOffset leaves bars of empty space past the last candle, so there is
    // room to draw ahead of price (Task 7) without panning first.
    timeScale: { timeVisible: true, rightOffset: 8, borderColor: '#262a33' },
    rightPriceScale: { borderColor: '#262a33' },
  };
}

/** Build the chart and its price pane.
 *
 * Returns `{chart, price, panes}`, where `panes` maps a role to its pane index;
 * later tasks add their own panes to that map (volume, RSI) beside `price: 0`.
 */
export function buildChart(container) {
  const LC = window.LightweightCharts;
  const chart = LC.createChart(container, chartOpts(LC));
  const price = chart.addSeries(LC.CandlestickSeries, CANDLE_OPTS, 0);
  return { chart, price, panes: { price: 0 } };
}
