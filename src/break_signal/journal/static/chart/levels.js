// The engine's support/resistance table, floated at the top-right of the price
// pane like TradingView's level readout. Pure: it turns the snapshot's `lines`
// into table HTML and computes nothing — side, value, touches and xATR all come
// straight from `snapshot_from_candles` on the server.

import { fmt } from './format.js';

/** `lines` is `snapshot.lines` (already sorted nearest-first by the server).
 *  `decimals` is the price precision the axis uses, so a level reads like a price.
 *  Shows at most `max` rows; empty string when there is nothing to show (the
 *  container is `#levels:empty { display:none }`). */
export function levelsHtml(lines, decimals = 2, max = 8) {
  const rows = (lines || []).slice(0, max).map((l) => {
    const res = l.side === 'resistance';
    return `<tr class="${res ? 'res' : 'sup'}">`
      + `<td>${res ? 'RES' : 'SUP'}</td>`
      + `<td>${fmt(l.value, decimals)}</td>`
      + `<td>${l.touches == null ? '–' : l.touches}</td>`
      + `<td>${l.dist_atr == null ? '–' : fmt(l.dist_atr, 1)}</td></tr>`;
  }).join('');
  if (!rows) return '';
  return '<table><tr><th>Side</th><th>Level</th><th>Touch</th><th>xATR</th></tr>' + rows + '</table>';
}
