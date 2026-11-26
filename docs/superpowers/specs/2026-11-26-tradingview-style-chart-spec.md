# Spec — TradingView-style chart page for Break Signal

**Date:** 2026-11-26
**Origin:** user supplied a TradingView screenshot (`OKX:PEPEUSDT.P`, 1h, BreakSignal indicator
loaded) and asked for "graph and tool exactly like trading view app".

## Problem

The journal dashboard at `/` already draws candles, engine trendlines and trade markers with
Lightweight Charts v4 — but in a 460 px panel wedged into a 2fr/1fr grid beside eleven other
panels. It has no volume, no RSI pane, no crosshair readout, and no way to draw on the chart.
Reading price action on it is not comparable to reading it on TradingView.

## What "exactly like TradingView" means here, and what it cannot mean

TradingView's drawing-capable charting library (Advanced Charts) is proprietary. **Lightweight
Charts is TradingView's own open-source library** and is what the dashboard already uses, so the
candles, axes, crosshair and grid are genuinely the same rendering family. What it does not ship
is panes-plus-drawing-tools out of the box: panes arrived in v5, and drawing objects must be
built on the series-primitives plugin API.

So: **match the layout and the interaction model, built on TradingView's own renderer.** Not a
pixel clone of their product chrome.

## Reference features (read off the screenshot)

| # | Feature | In scope |
|---|---|---|
| 1 | Full-viewport chart — left drawing rail, candles centre, price axis right, time axis bottom | yes |
| 2 | Volume histogram, coloured by bar direction, in its own band under price | yes |
| 3 | RSI 14 + its SMA in a separate bottom pane, with band guides | yes |
| 4 | Symbol · timeframe · exchange header with live `O H L C` and change % that follows the crosshair | yes |
| 5 | Timeframe buttons (`1h` `4h` `D`) rather than a dropdown | yes |
| 6 | Indicator badge naming the active study and its state | yes |
| 7 | Left drawing rail: trendline, horizontal, ray, rectangle, fib, text, measure | yes |
| 8 | Drawings persist and can be selected, moved and deleted | yes |
| 9 | Dashed crosshair with price-axis and time-axis labels | yes |
| 10 | Indicator picker (add/remove EMA, BB, MACD) | **no — deferred** |
| 11 | Bar replay | **no — deferred** |
| 12 | Click-chart-to-arm a price alert | **no — deferred** |

Items 10–12 were offered and explicitly dropped from v1.

## Locked decisions (answered 2026-11-26)

| Question | Decision | Consequence |
|---|---|---|
| Where does it live? | **New full-screen `/chart` page.** `/` keeps the journal dashboard unchanged. | The live GCP dashboard cannot regress. Two pages, one shared data API. |
| Where do drawings live? | **Server-side in `journal.db`.** | New `drawings` table + REST API; drawings follow the user across devices and survive a container rebuild; the coach can read hand-drawn levels. |
| v1 scope | **Core chart parity + drawing tools.** | No indicator picker, no replay, no click-to-alert. |

## Carried-over constraints from the existing system

These are properties of the codebase this page plugs into, not new choices:

- Python 3.11+, asyncio, aiohttp. **No Node toolchain, no build step, no npm dependency** — the
  service ships as a Docker image to a Pi 5 / GCP e2-micro with 1 GB RAM.
- `core/indicators.py` and `journal/analytics.py` are **the only places numbers are computed.**
  The page must not compute RSI, ATR or volume ratios in JavaScript.
- Reads need no auth (the GCP dashboard is public read-only). **Every write is gated** on
  `X-Journal-Token` compared with `hmac.compare_digest`.
- Every JSON payload passes through `json_safe()` — browsers reject `Infinity` / `NaN`.
- `core/` and `notify/base.py` must never import `journal`.
- Symbols are canonical OKX-style instIds (`PEPE-USDT-SWAP`) everywhere; providers translate at
  their own edge.
- There is **no JavaScript test harness** in this repo and adding one is out of scope. JS is
  verified by Python assertions on the served bytes plus a real browser smoke check.

## Success criteria

1. `/chart` fills the viewport: candles, a volume band, an RSI pane, left drawing rail.
2. The header shows `O H L C` and change % tracking the crosshair; blank-safe off-chart.
3. `1h` / `4h` / `D` switch timeframe without a page reload.
4. The engine's support/resistance lines and the stored signal/trade markers still render.
5. A trendline drawn on `PEPE-USDT-SWAP 1h` is still there after a hard refresh, and is **not**
   there after switching to `SOL-USDT-SWAP`.
6. `PEPE-USDT-SWAP` prices read as five significant digits, not `0.00000355`.
7. With `web.write_token` empty the page loads and draws nothing editable, without errors.
