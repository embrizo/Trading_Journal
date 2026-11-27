# Task 5 report: volume and RSI panes

Commit: a43a146 feat(chart): volume and RSI panes

## Implemented
- panes.js: `chart.addPane()` x2; volume HistogramSeries (pane 1), RSI + RSI-SMA LineSeries (pane 2); stretch 3/1/1; RSI price lines at 70/30 (dashed) and 50 (dotted); colours UP/DN per bar, accent purple RSI, --res yellow SMA. Exported `volumeData(candles)` helper. Returns `{chart, price, volume, volMa, rsi, rsiMa, panes:{price:0,volume:1,rsi:2}}`.
- main.js: feeds volume (from candles), vol_sma20, rsi14, rsi_sma14, each guarded with `|| []`; error path clears all five series. No `/1000`.

## Deviations (please review)
1. Extra series `volMa` (vol_sma20 line on the volume pane). The brief's test requires `vol_sma20` be consumed by main.js, and the data is supplied, so it is drawn. It is an addition to the brief's return shape.
2. Volume uses `priceScaleId: 'volume'` rather than `''`, so volume and its SMA share one scale and stay aligned (with `''` each series may get its own scale). scaleMargins applied via `volume.priceScale().applyOptions`.

## TDD
RED: `python -m pytest tests/test_chart_page.py -q`
```
>           assert js.count("addPane()") == 2, "price + volume + RSI = two extra panes"
E           AssertionError: price + volume + RSI = two extra panes
E           assert 0 == 2
1 failed, 9 passed in 0.99s
```
Expected: panes.js had no addPane yet.
GREEN: `python -m pytest tests/test_chart_page.py -q` -> `10 passed in 0.68s`
Full: `python -m pytest tests/ -q -m "not live"` -> `384 passed, 4 deselected` (baseline 383 + the new test).

## Browser (SOL-USDT-SWAP 1H, built-in browser)
Three stacked panes (candles / volume with yellow SMA / RSI with purple line, yellow SMA, 70/50/30 guides) on one time axis. Dragging the time axis rescaled and panned all three in step. Console shows only a 502 for `/api/chart?symbol=PEPE-USDT-SWAP`, left over from an earlier PEPE load in that tab's history (the network log shows it); no errors from the SOL loads. Server stopped.

## Self-review
- addPane() appears exactly twice (kept out of comments). Empty/missing arrays handled. Stray BOM added by my PowerShell edit was removed before commit.
- Minor: volume pane shows a "100.00" axis label from the overlay scale; cosmetic, not addressed.
