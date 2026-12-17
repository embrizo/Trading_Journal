// Chart construction. Lightweight Charts v5 only: every series is created with
// chart.addSeries(LC.<SeriesDefinition>, opts, paneIndex). v5 removed the v4
// per-type helper methods, so that call form is the only one that works here.

const CANDLE_OPTS = {
  upColor: '#2a9d8f', downColor: '#e76f51',
  wickUpColor: '#2a9d8f', wickDownColor: '#e76f51',
  borderVisible: false,
};

// The axis and crosshair read UTC — candle `time` is epoch seconds (UTC) and the
// library has no timezone option — so the clock would show GMT+0. The trader is
// in Bangkok, so shift the *display* by +7h here. Only the labels change: candle
// `time`, drawing anchors and the bar grid stay UTC, so nothing in the data moves.
const TZ_OFFSET_SEC = 7 * 3600;        // GMT+7 (Asia/Bangkok)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
// Add the offset, then read the clock with getUTC* so the result is the same
// GMT+7 wall time in every viewer's browser, whatever their own timezone is.
const shifted = (timeSec) => new Date((timeSec + TZ_OFFSET_SEC) * 1000);

/** The dashboard's dark theme plus the crosshair and time-scale the chart page wants.
 *
 * A function rather than a const because `crosshair.mode`, the dashed line styles
 * and `TickMarkType` read enums off the UMD global, which only exists once the
 * pinned bundle has loaded.
 */
function chartOpts(LC) {
  const cross = { color: '#8b91a0', width: 1, style: LC.LineStyle.Dashed, labelBackgroundColor: '#262a33' };
  // Axis ticks: the library asks for year / month / day / time; render each in GMT+7.
  const tickMarkFormatter = (timeSec, tickType) => {
    const d = shifted(timeSec);
    switch (tickType) {
      case LC.TickMarkType.Year:       return String(d.getUTCFullYear());
      case LC.TickMarkType.Month:      return MONTHS[d.getUTCMonth()];
      case LC.TickMarkType.DayOfMonth: return String(d.getUTCDate());
      case LC.TickMarkType.Time:       return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
      default:                         return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
    }
  };
  // Crosshair label: full date + time, also GMT+7.
  const timeFormatter = (timeSec) => {
    const d = shifted(timeSec);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(2)}`
      + ` ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
  };
  return {
    autoSize: true,
    layout: { background: { color: '#171a21' }, textColor: '#d7dae0' },
    grid: { vertLines: { color: '#262a33' }, horzLines: { color: '#262a33' } },
    crosshair: { mode: LC.CrosshairMode.Normal, vertLine: { ...cross }, horzLine: { ...cross } },
    localization: { timeFormatter },
    // rightOffset leaves bars of empty space past the last candle, so there is
    // room to draw ahead of price (Task 7) without panning first.
    timeScale: { timeVisible: true, rightOffset: 8, borderColor: '#262a33', tickMarkFormatter },
    rightPriceScale: { borderColor: '#262a33' },
  };
}

/** One volume histogram point from a candle, coloured by its direction. The live
 *  poll updates a single bar with this, so the colour rule lives in one place. */
export function volumeBar(c) {
  return { time: c.time, value: c.volume, color: c.close >= c.open ? UP : DN };
}

const UP = '#2a9d8f';
const DN = '#e76f51';
const RES = '#e9c46a';
const ACCENT = '#a78bfa';
const EMA20 = '#f4a261';
const EMA50 = '#4cc9f0';
const BB_BAND = '#6b7280';
const BB_BASIS = '#9aa0ab';

/** Build the chart with its price, volume and RSI panes.
 *
 * Returns `{chart, price, volume, rsi, rsiMa, panes}`, where `panes` maps a role
 * to its pane index. All three panes share the chart's single time scale.
 */
export function buildChart(container) {
  const LC = window.LightweightCharts;
  const chart = LC.createChart(container, chartOpts(LC));
  const price = chart.addSeries(LC.CandlestickSeries, CANDLE_OPTS, 0);

  chart.addPane();
  chart.addPane();
  const panes = { price: 0, volume: 1, rsi: 2 };
  // MACD lives in a 4th pane created on demand (main.js: an empty pane cannot be
  // collapsed in v5, so it is added when enabled and removed when disabled).

  // ── optional studies, all created hidden; the Indicators menu toggles them ──
  const overlay = (color, extra = {}) => chart.addSeries(LC.LineSeries, {
    color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
    visible: false, ...extra,
  }, panes.price);
  // EMA 20 / 50 and Bollinger Bands (20, 2) ride the price pane's own scale.
  const ema20 = overlay(EMA20);
  const ema50 = overlay(EMA50);
  const bbUpper = overlay(BB_BAND);
  const bbBasis = overlay(BB_BASIS, { lineStyle: LC.LineStyle.Dashed });
  const bbLower = overlay(BB_BAND);

  // Volume and its average share one scale so the bars and the line stay
  // aligned, and it is the volume pane's own right scale rather than an overlay:
  // an overlay leaves that scale empty, and an empty price scale renders a stray
  // default 0-100 axis beside the bars (hiding it instead throws inside v5.3.0).
  const volume = chart.addSeries(LC.HistogramSeries, {
    priceFormat: { type: 'volume' }, priceScaleId: 'right', lastValueVisible: false, priceLineVisible: false,
  }, panes.volume);
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0 } });
  const volMa = chart.addSeries(LC.LineSeries, {
    color: RES, lineWidth: 1, priceScaleId: 'right', priceLineVisible: false, lastValueVisible: false,
  }, panes.volume);

  const rsi = chart.addSeries(LC.LineSeries, {
    color: ACCENT, lineWidth: 1, priceLineVisible: false,
    priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    // RSI is a 0-100 oscillator, and the 30/70 guides below are price lines,
    // which take no part in autoscale. Left to scale to its data the pane fits
    // 40-60 on a quiet market and the guides leave the view; TradingView pins
    // the range, so pin it here.
    autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
  }, panes.rsi);
  const rsiMa = chart.addSeries(LC.LineSeries, {
    color: RES, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
  }, panes.rsi);

  // Standard RSI guides, as price lines on the RSI series rather than extra series.
  const guide = (p, style) => rsi.createPriceLine({
    price: p, color: '#8b91a0', lineWidth: 1, lineStyle: style, axisLabelVisible: true, title: '',
  });
  guide(70, LC.LineStyle.Dashed);
  guide(50, LC.LineStyle.Dotted);
  guide(30, LC.LineStyle.Dashed);

  const stretch = [3, 1, 1];
  chart.panes().forEach((p, i) => p.setStretchFactor(stretch[i]));

  return { chart, price, volume, volMa, rsi, rsiMa, panes,
           ema20, ema50, bbUpper, bbBasis, bbLower };
}

/** Volume histogram points from candles, each bar coloured by its direction. */
export function volumeData(candles) {
  return (candles || []).map(volumeBar);
}
