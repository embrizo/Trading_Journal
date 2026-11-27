# Task 2 report

## Implemented
- config.py: `bar_seconds` tries the key as given, then `.upper()`; unknown bars still raise ValueError. `15m` unchanged.
- tools.py: `indicator_series` (rsi14, rsi_sma14, vol_sma20; int seconds; finite only) and `price_decimals`, beside `snapshot_from_candles`.
- web.py: module-level `_chart_rest`, `_params_dict` (15 fields in brief order); `/api/chart` gains `indicators` + `params`; `/api/config` gains `params` + `exchange`.
- tests/test_chart_api.py: 3 tests + 9-case parametrised test (`raising=True` per ruling).

## TDD evidence
RED: `python -m pytest tests/test_chart_api.py -q` ->
`ImportError: cannot import name 'indicator_series' from 'break_signal.journal.tools'` / `1 error in 0.83s` (expected).
Step 7 RED (price test before `price_decimals`): `9 failed, 3 passed`.
GREEN: focused `12 passed in 0.56s`; full `python -m pytest tests/ -q -m "not live"` -> `361 passed, 4 deselected in 7.76s` (baseline 349 + 12).

## Deviations / findings (important)
1. **Brief's premise about `sma` was wrong.** `core.indicators.sma` uses a cumulative sum, so `sma(rsi, 14)` with leading NaN returns ALL NaN; the first GREEN attempt failed with `IndexError` on `out["rsi_sma14"][0]`. Fix kept inside `indicator_series`: SMA applied to RSI's finite tail only, warm-up re-padded with NaN. `core` untouched. (Latent hazard: any other caller doing `sma` over a NaN-leading array.)
2. **`price_decimals` rule is not uniform 5-sig-digits.** The brief's table is inconsistent with a single formula: 0.7109->4, 0.064->5, 0.006416->6 are 4-sig-digit, while 231.5->2, 45.67->3, 2.5->4, 0.00035468->8 and below are 5-sig. Implemented `4 - floor(log10 p)`, with `3 - floor(log10 p)` for 0.001 <= p < 1, clamped [2,12]; non-finite/<=0 -> 2. Matches every table row. Task 4's `format.js` must mirror this exactly, including the sub-dollar band (the test name's "five significant digits" is slightly inaccurate for that band).

## Files changed
src/break_signal/config.py, src/break_signal/journal/tools.py, src/break_signal/journal/web.py, tests/test_chart_api.py

## Self-review
Additive response keys; existing dashboard tests pass untouched; no extra indicators/config. Seconds-vs-ms boundary documented in `indicator_series` docstring.
