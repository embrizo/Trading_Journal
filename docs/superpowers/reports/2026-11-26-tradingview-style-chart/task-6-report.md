# Task 6 report

Commit: aa5ef85 feat(chart): crosshair OHLC legend, indicator badge, engine lines and markers

## Implemented
- legend.js: attachLegend({chart, price, els:{ohlc,badge}}) -> {update, setBadge, setCandles}. Subscribes crosshair, reads param.seriesData.get(price), previous bar looked up by time from candle list (setCandles), colours by sign, priceDecimals per value. param.time undefined -> falls back to last bar.
- format.js: msToSec(ms) exported (the only division).
- main.js: drawLines (one LineSeries per snapshot line, pane 0, removed on reload and on error), buildMarkers (signals + trades), one createSeriesMarkers handle created in boot and updated via .setMarkers, badge = "BreakSignal" + Object.values(d.params). All ms fields (anchor_ts, last_ts, candle_ts, opened_ts, closed_ts) go through msToSec; candle/indicator times untouched. No /1000 in main.js.
- chart.html: added #legend/#ohlc/#badge overlay + CSS (the page had no legend nodes; not in the brief's file list, necessary).
- tests: brief's test + legend.js added to served-JS parametrize + main references msToSec / format.js exports it (Ruling 18). /1000 guard kept.

## TDD
RED (`python -m pytest tests/test_chart_page.py -q`): 
```
>           assert "subscribeCrosshairMove" in leg
E           AssertionError: assert 'subscribeCrosshairMove' in ''
FAILED test_modules_are_served_as_javascript[/static/chart/legend.js]
FAILED test_served_modules_keep_the_v5_and_units_contract
FAILED test_legend_and_overlays_are_wired
3 failed, 9 passed
```
Expected: legend.js does not exist (empty body), msToSec absent.
GREEN: `12 passed in 0.78s`. Full suite: `386 passed, 4 deselected` (baseline 384 + 2 new cases).

## Browser (fresh tab, SOL-USDT-SWAP 1D)
- Legend shows last bar on load; hovering a bar changed O/H/L/C and change (red for down bar); moving pointer off chart restored last bar (O69.660 H71.030 L65.770 C70.430 +0.780 (+1.12%)).
- Badge: "BreakSignal 5 3 10 400 300 10 3 0 0 0.1 0.25 12 3 0.3 1.5 0.5".
- 5 engine lines drawn (yellow resistance / blue support), visible converging at right.
- Console clean.
- CONCERN: the journal on this machine has no stored signals/trades (db_symbols empty, signals/trades empty for SOL 1D), so real markers could not be seen. I verified by temporarily stubbing window.fetch for /api/chart with synthetic signals/trades whose ms timestamps were derived from candle times; arrows, circle and square landed on the intended bars (#1 up arrow 10 bars back, #2 down arrow 30 back, trade circle 20 back, square 5 back). Stub was page-local, nothing persisted.
- Server stopped.

## Self-review
- Task 7 can add a drawing store to loadChart (drawLines/markers/legend are separate helpers, state extended not restructured).
- Deferred minors left untouched. Legend innerHTML uses only numeric formatted values.
- Marker text uses s.source / t.direction as the dashboard does (dashboard escapes none for markers; canvas text, not HTML).
