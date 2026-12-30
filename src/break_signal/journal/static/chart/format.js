// Number formatting for the /chart page. No DOM, no network — pure functions.

/** Decimals needed to show `price` with ~5 significant digits, clamped to [2, 12].
 *
 * Mirrors Python's `tools.price_decimals`, which is the server-side source of
 * truth: both must agree or the axis and the journal would disagree on the same
 * instrument. Prices in [0.001, 1) get one digit less (4 significant digits),
 * the usual exchange display for sub-dollar coins: 0.7109, 0.06400, 0.006416.
 */
export function priceDecimals(price) {
  if (!Number.isFinite(price) || price <= 0) return 2;
  const exp = Math.floor(Math.log10(price));
  const digits = price >= 0.001 && price < 1 ? 3 : 4;
  return Math.max(2, Math.min(12, digits - exp));
}

/** Epoch milliseconds to epoch seconds (Lightweight Charts' time unit).
 *
 * /api/chart deliberately mixes units: candle and indicator `time` are already
 * seconds, but snapshot line anchors, signal `candle_ts` and trade `opened_ts` /
 * `closed_ts` are milliseconds. Every ms field goes through here; nothing else divides.
 */
export function msToSec(ms) {
  return ms / 1000;
}

/** `x` to `d` decimals; en-dash for null/undefined, strings pass through. */
export function fmt(x, d = 2) {
  if (x == null) return '–';
  if (typeof x === 'string') return x;
  return Number.isFinite(x) ? x.toFixed(d) : '–';
}

/** Percent change from `a` to `b`, e.g. pctChange(100, 103) === 3. */
export function pctChange(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return null;
  return (b / a - 1) * 100;
}

/** Compact elapsed duration from milliseconds: e.g. `5d`, `2d 4h`, `6h`, `45m`. */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 1) return '<1m';
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

/** Compact volume readout: e.g. `200.8M`, `14.2K`, `1.25B`. */
export function formatVolume(v) {
  if (!Number.isFinite(v) || v < 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v >= 100 ? Math.round(v).toString() : v.toFixed(2);
}
