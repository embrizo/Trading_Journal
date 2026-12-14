# Claude handoff — Break Signal

**Last Updated:** 2026-12-14 (session 17 — chart review fixes + watchlist/link, redeployed to the GCP VM)
**Workspace:** two clones exist — `D:\etc\Program\7Days\Trading_Journal` (session 7) and
`G:\7Days\Trading_Journal` (sessions 1–6, 8, 12). Neither is canonical; the remote is.
Pull before working, and check `git status` in the *other* clone before assuming it is idle.
**⚠ Sync status (2026-12-14):** `origin/main` is at **`f078fef`** (session-17 chart review fixes +
watchlist/link), and the **`D:` clone matches it** (session 17 ran there). The `G:` clone is behind —
`git fetch origin` → `git pull --ff-only origin main` there before working. If `--ff-only` refuses, that
clone has local commits — rebase them onto `origin/main`, don't force. The GCP VM is also on `f078fef`.
**Repo:** https://github.com/embrizo/Trading_Journal (`main`) — the old `Break_Signal` remote is archived
**Primary Language/Runtime:** Python 3.11+ (asyncio); Pine Script v6 (Phase 1)

Read this first in any new session on this project. Update it at the end of every session
that does real work.

---

## Status: J0–J6 built; Gemini coach and Telegram verified live; M6 backtest done (2026-09-24)

Everything in [`JOURNAL_AI_IMPLEMENTATION_PLAN.md`](JOURNAL_AI_IMPLEMENTATION_PLAN.md)
§5 J0–J6 is implemented (embeddings deliberately deferred), unit-tested and pushed.
The three front-ends (CLI, Claude Code MCP, Telegram bot) share one `Tools` surface;
`analytics.py` is the only place numbers are computed. **The coach now supports Gemini**
(`ai.provider: auto | gemini | anthropic` in `coach.py`/`config.py`, landed in commit
`24aa7a5` — the "user will swap to Gemini" item from session 6 is done, not just planned).
Session 7 ran on a fresh clone (new machine) and closed out several live-check gaps:

- **Telegram command bot — verified live** (2026-09-23, session 7): real bot token from
  BotFather, chat id found via `getUpdates` after the user messaged the bot, `channels.telegram`
  + `telegram_bot` both enabled in the local `config.yaml` (gitignored — token/chat_id never
  committed). `/help` round-tripped for real over the network, `/trade` parse errors came back
  correctly, and a successful `/trade` left trade #1 (XRP 4H LONG) in the journal. **`/stats` was
  never actually sent — still unchecked live.** `allowed_chat_ids`
  restricts writes to that one chat id, per `CLAUDE.md`.
- **AI coach `/ask` — verified live with a real Gemini key** (2026-09-23, session 7): user
  pasted a real `GEMINI_API_KEY` into `config.yaml`'s `ai.api_key` themselves; `ai.model:
  gemini-3.6-flash` alone is enough to trigger `is_gemini` (no explicit `ai.provider` needed).
  `python -m break_signal.journal ask "..."` ran 4 real tool calls (`journal_memories`,
  `journal_list_rules`, `journal_stats`, `journal_search_trades`) and answered correctly with
  n=0 for closed trades — no invented numbers. First two attempts hit a 429 (free-tier rate
  limit, confirmed transient — a direct single-shot call succeeded immediately, and the same
  `/ask` call succeeded a few seconds later). Confirmed `gemini-3.6-flash` is the right current
  model: Google's own 404 for the older `gemini-2.5-flash` names it as the replacement.
  Discovered `requirements-ai.txt` / `pyproject.toml`'s `[ai]` extra were missing `google-genai`
  entirely (fixed in `b277c8e`, before this test).
- **`/review` and the weekly narrative — verified live on Gemini** (2026-09-24, session 8),
  against a scratch copy of the journal with one trade closed in it. The review was sound and
  `parity_check` correctly flagged a number the model had computed itself. Fixed on the way:
  the narrative **crashed** on `profit_factor = inf` (no losses in the period), and Gemini was
  emitting LaTeX and 16-digit floats. **The Anthropic path (`ai.provider: anthropic`) is still
  unverified** — no Anthropic key has ever been used against this coach.
- OKX — still 403/DNS-blocked from this ISP too (a second, different machine). `exchange:
  binance` worked around it again; watcher, `market_snapshot` and the dashboard chart all run
  live. OKX REST + WS were verified live on 2026-09-07 from a third machine and remain the default.
- Docker build on the Pi — `docker compose config` validates; image not built
- `chart_png` — matplotlib now installed on this machine (session 7: `pip install pandas
  mplfinance matplotlib`, all missing on the fresh clone) but not yet exercised

Break Signal itself (Phase 2 watcher) is unchanged in behaviour except: alerts now
persist to `journal.db` and carry a history footer, and the startup backfill retries
instead of crashing when OKX is unreachable.

---

## What this project is

Automated trendline detection and breakout alert system for `OKX:SOLUSDT.P` (perpetual futures) on 1D and 4H timeframes. It auto-draws valid support/resistance trendlines from fractal pivots, then pushes high-conviction breakout alerts to Telegram and Discord when price closes through a line. No trading — read-only public market data only.

Three phases: Pine Script indicator on TradingView (Phase 1) → Python watcher service on Raspberry Pi 5 (Phase 2) → optional web dashboard (Phase 3, not started).

Full spec: [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) — algorithm (§2), Pine details (§3), Python service design (§4), milestones (§6), risks (§7), locked decisions (§8).

## Architecture summary

- **Pine indicator** — [pine/break_signal.pine](pine/break_signal.pine): whole algorithm in one Pine v6 file; draws lines, fires JSON `alert()`. Complete.
- **`core/`** — pure algorithm, no I/O, fully tested:
  - [indicators.py](src/break_signal/core/indicators.py) — Pine-matching RMA / ATR / RSI / SMA
  - [pivots.py](src/break_signal/core/pivots.py) — fractal pivots
  - [trendline.py](src/break_signal/core/trendline.py) — build / validate / score lines
  - [breakout.py](src/break_signal/core/breakout.py) — confirmed-close break test + filters
  - [engine.py](src/break_signal/core/engine.py) — ties pivots→lines→breaks per bar
  - [state.py](src/break_signal/core/state.py) — SQLite/WAL dedupe of sent alerts
  - `params.py`, `types.py` — config dataclasses + `Candle`/`Trendline` models
- **`data/`** — one `(rest, ws)` provider pair per exchange behind [`data.provider(exchange)`](src/break_signal/data/__init__.py); `config.exchange` picks. Callers never import an exchange module directly, and **symbols are canonical OKX-style instIds everywhere** — each provider translates at its own edge.
  - **OKX** (default, written 2026-09-07): [okx_rest.py](src/break_signal/data/okx_rest.py) (paged backfill: `/candles` then `/history-candles` with `after`, confirmed bars only, reversed to oldest-first) + [okx_ws.py](src/break_signal/data/okx_ws.py) (live `wss://ws.okx.com:8443/ws/v5/business`, text `ping`/`pong` after 20s idle, reconnect w/ backoff, only `confirm=="1"`). REST verified live 2026-09-07; WS not yet run live. Hosts: `OKX_REST_URL` / `OKX_WS_URL`.
  - **Binance** USDⓈ-M futures (added 2026-09-23): [binance_rest.py](src/break_signal/data/binance_rest.py) (`/fapi/v1/klines`, 1500/call, paged backwards with `endTime`; no `confirm` flag, so the forming bar is dropped by `closeTime` vs the clock) + [binance_ws.py](src/break_signal/data/binance_ws.py) (`/market/ws/<sym>@kline_<interval>`, emits on `k.x == true`; the library answers Binance's ping frames, so no manual heartbeat). **The WS path must be `/market/ws/`** — the legacy `/ws/` path accepts the connection and then sends nothing, so the watcher sat "subscribed" forever with zero candles and zero warnings (found and fixed session 7; the session-6 "verified live" only ever saw the subscribe log line). REST verified live; WS verified live on the `/market/ws/` path 2026-09-23 (a real closed 1m candle). Hosts: `BINANCE_REST_URL` / `BINANCE_WS_URL`.
- **`notify/`** — [base.py](src/break_signal/notify/base.py) protocol + [telegram.py](src/break_signal/notify/telegram.py) + [discord.py](src/break_signal/notify/discord.py); failures isolated per channel.
- **`render/`** — [chart.py](src/break_signal/render/chart.py): mplfinance snapshot with lines drawn.
- **`backtest/`** — [replay.py](src/break_signal/backtest/replay.py): growing-window replay → CSV.
- **`journal/`** — added 2026-09-20 (plan phases J0 + J1): [db.py](src/break_signal/journal/db.py) (`JournalDB`, SQLite WAL, separate `data/journal.db`, seed word bank), [models.py](src/break_signal/journal/models.py), [parser.py](src/break_signal/journal/parser.py) (one-line trade/close syntax), [analytics.py](src/break_signal/journal/analytics.py) (**the only place metrics are computed**), [rules.py](src/break_signal/journal/rules.py) (structured rule engine + seed rules), [similar.py](src/break_signal/journal/similar.py) (deterministic similar-trade ranking), [tools.py](src/break_signal/journal/tools.py) (`Tools` — the one shared JSON-safe tool surface), [mcp_server.py](src/break_signal/journal/mcp_server.py) (FastMCP stdio → Claude Code via [.mcp.json](.mcp.json)), [cli.py](src/break_signal/journal/cli.py) (`python -m break_signal.journal …`). Coach behaviour rules: [CLAUDE.md](CLAUDE.md). Spec: [`JOURNAL_AI_IMPLEMENTATION_PLAN.md`](JOURNAL_AI_IMPLEMENTATION_PLAN.md).
- **`/chart` page** (2026-11-27→28, sessions 13–14) — a TradingView-style full-page chart served by `web.py` at `/chart`, ES modules under [`journal/static/chart/`](src/break_signal/journal/static/chart/) (no build step): `main.js` (wiring, data load, markers, the magnet / log-scale / hide-drawings top-bar toggles and the Indicators dropdown, **and the pointer state machine, the keyboard shortcuts and the style picker** — `attachDrawTools` lives here), `panes.js` (candles / volume / RSI panes, the hidden EMA/BB price-pane overlays, and the on-demand MACD pane), `legend.js` (crosshair OHLC), `drawings.js` (`KINDS` registry + `DrawingStore`: the id→primitive map and persistence, *not* which tool is armed), `toolbar.js` (the rail's click-to-select tool state only), `watchlist.js` (the right-hand live-price panel — read-only here; add/remove stays on the dashboard), `levels.js` (the S/R table built from the snapshot lines), `api.js`, `format.js`, and `primitives/` (`base.js` — with the shared `rayToEdge()` — plus the 14 storable shapes `trendline`, `hline`, `vline`, `ray`, `arrow`, `rect`, `channel`, `fib`, `fibext`, `fibtime`, `pitchfork`, `gannfan`, `gannbox`, `text`, and the transient non-stored `measure`). Drawings persist in the `drawings` table via `GET/POST /api/drawings` (read open, write needs `web.write_token`); the coach reads them with the read-only `journal_drawings` tool (`Tools.drawings()`). **Lightweight Charts is pinned to 5.3.0** on both `/chart` and `/` (the dashboard was migrated from 4.2.0 in session 13).
- **[watcher.py](src/break_signal/watcher.py)** — one (symbol, timeframe) async worker; **[__main__.py](src/break_signal/__main__.py)** — entrypoint / asyncio runner.

## Locked decisions

- **Exchange:** OKX V5 public API, `instId=SOL-USDT-SWAP`, is the reference — it is what the Pine indicator charts and what the params were tuned against, so keep it for parity. **Since 2026-09-23 Binance USDⓈ-M futures is a supported alternative** (`exchange: binance`) for when OKX is blocked; instIds stay the naming scheme either way. The plan §4 predates all of this and still says Binance in places for the wrong reason.
- **Timeframes:** **1D only** since 2026-09-24 — in `config.example.yaml` as well as the working configs. 4H was watched until then; M6 measured it as break-even before costs on SOL/BTC/ETH (PF 1.02–1.14 vs 1D's 1.66–2.18, see `BACKTEST_REPORT.md`) and the user dropped it. The engine still supports any bar the exchange does, and 4H trades can still be journaled by hand; this is about which timeframes raise alerts.
- **Quality mode:** strict — `atrBreak=0.30`, `minTouches=3`, `maxViolations=0`, volume + body filters ON.
- **Notifications:** Telegram Bot API + Discord webhook, failures isolated.
- **Hosting:** Raspberry Pi 5, ARM64 Docker, SQLite WAL mode.
- **No API keys** for market data (public endpoints). Telegram token + Discord webhook go in `config.yaml` (gitignored).

## Key implementation notes (don't re-litigate)

- **Validity walk stops at `last_bar - 1`.** In [trendline.py](src/break_signal/core/trendline.py) `_build_side` walks through `last_bar - 1`, NOT `last_bar` like the literal Pine loop. The Python engine rebuilds lines every bar in one pass; including the current bar would let a breaking close invalidate the line before the break block sees it. Walking to `last_bar-1` reproduces Pine's *effective* behaviour. **If Pine and Python ever disagree on a break bar, look here first.**
- **Line id** is keyed on pivot open-time (ms): `f"{side}:{ts_a}:{ts_b}"`, not bar index — stable across restarts. (Pine uses `bar_index`; intentional divergence.)
- **OKX candles are newest-first**; reverse before processing. Last array element is `"1"` when the bar is confirmed — only act on confirmed bars. History beyond ~100 bars: `/api/v5/market/history-candles`.
- **Multi-scale pivots (Session 4).** Detection now merges a coarse (`pivot_len`) and a fine (`pivot_len_fine=3`) fractal scale so consolidation trendlines across minor swings are caught. Merged set is deduped + capped at `max_pivots` so loop bounds are unchanged. Pair building orders anchors explicitly (merged pivots aren't sorted). Toggle: `use_fine_pivots`. Keep Pine `mergeP`/`touchGap` in exact parity with `pivots.merge_pivots` + `engine.touch_gap`.
- **Journal rules (Session 5).** `journal/analytics.py` is the only place R / PnL / stats are computed; `db.close_trade` calls it and caches `r_multiple`/`pnl_amount` on the row. Missing user input stays NULL — never inferred. `journal` imports `core` (for `Signal`); `core` and `notify/base.py` (+ the alert notifiers) must never import `journal`. `notify/telegram_bot.py` is the deliberate exception — it is a journal front-end that happens to live under `notify/`. `watcher` imports `journal.footer` lazily; `__main__` at the top. Test fixture in `tests/test_analytics.py` has hand-computed golden numbers — if it fails, analytics changed, not the data.
- **Stats count by stored `outcome`, not by R sign** (code-review fix, 2026-09-20). `analytics.closed()` = CLOSED with an outcome; `with_r()` = those with an R. wins/losses/BE/streaks/PF use `outcome`; avg R / drawdown / curve use R. A user override at close (`outcome="BE"` on a +0.5R trade) is therefore honoured everywhere. Over MCP, PF=∞ is serialised as the string `"inf"`.
- **Schema changes go through `db._MIGRATIONS`** — append `(version, fn)`, bump `SCHEMA_VERSION`, keep the CREATE block current for fresh DBs, and never put a new column's index in `_SCHEMA` (the column doesn't exist yet on old files; create it in the migration fn). Fresh DBs also run every step, so steps must be idempotent (check `_has_column`).
- **Memories are derived, never written by the LLM.** `memory.derive()` is the only source; the coach reads them. Thresholds: n ≥ 5, win ≥ 70 % / ≤ 35 %, 90 d; rules ≥ 3 breaks.
- **All writes go through `journal/tools.py`** — CLI, MCP and (J3) Telegram. Never call `JournalDB.add_trade/close_trade` directly from a front-end; you'd skip rule checks, seeding, auto-link and ctx copy.
- **Signal ids in alerts (J2).** The watcher inserts the `signals` row *before* dispatching so the alert footer can say `--signal <id>` / `skip <id>`. `signals` is UNIQUE on (symbol, tf, line_id, candle_ts); CSV imports synthesise `line_id = csv:<side>:<line>` because the CSV has no line id.
- **`/chart` conventions (session 13, don't re-litigate).**
  - **Timestamp units are mixed on purpose.** `candles[].time` and `indicators.*[].time` are **seconds**; `snapshot.lines[].anchor_ts`/`.last_ts`, `signals[].candle_ts`, `trades[].opened_ts`/`.closed_ts` and `drawings[].points[].ts` are **milliseconds**. `snapshot_from_candles` is the coach's `market_snapshot` MCP output and `dashboard.html` depends on its ms fields, so converting it would break both. `static/chart/primitives/base.js` owns the conversion via `msToSec`/`secToMs`, and a committed test asserts `main.js` contains no `/1000`.
  - **`measure` is deliberately not a storable `kind`.** The DB CHECK rejects it, it is absent from `KINDS`, and a test asserts the word never appears in `drawings.js`. It attaches directly to the series.
  - **`attachPrimitive` does not schedule a repaint in v5.3.0.** `base.js`'s `attached()` calls `requestUpdate()` for that reason; removing it makes every drawing attach correctly and render **invisible** — browser-only, invisible to pytest.
  - **Drawings deliberately bypass `journal/tools.py` for writes.** The "all writes go through tools.py" rule above protects trade invariants (rule checks, tag seeding, signal auto-link, ctx copy); drawings have none. `Tools.drawings()` is the coach's read path only.
  - **`drawings` was first added to `_SCHEMA` with `CREATE TABLE IF NOT EXISTS` and no `SCHEMA_VERSION` bump**, following the `watchlist`/`price_alerts` precedent — the `_MIGRATIONS` rule governs new *columns* on existing tables. **But widening the `kind` CHECK to admit new tools *does* go through `_MIGRATIONS`** (session 14: `_migrate_v4` added `vline`/`arrow`/`channel`, `_migrate_v5` the five Fib/Gann kinds; `SCHEMA_VERSION` is now **5**): SQLite cannot `ALTER` a CHECK, so each step rebuilds the table (RENAME → recreate with the new CHECK → `INSERT … SELECT` → drop). When adding a tool, keep three lists in lockstep — the CREATE block's CHECK in `db.py`, the new migration's CHECK, and `web.py`'s `DRAWING_KINDS` tuple — and register the kind in `drawings.js` `KINDS` + the rail.
  - **An empty pane cannot be collapsed in v5.3.0.** Neither `setStretchFactor(0)`/`0.0001` nor `setHeight(0)` shrinks a *rendered* pane, but the library drops a pane once its last series is removed. So MACD is a 4th pane **created on enable** (`addPane` + 3 series from the cached indicators) and **removed on disable** (`removeSeries`) — clean add/remove, no stray axis. EMA/BB are plain price-pane overlays toggled by `visible`. (Same family as the "do not hide an empty price scale" trap above.)
  - **No arithmetic in JS — the `analytics.py` rule extends to the chart's indicators.** EMA, stdev/Bollinger and MACD are computed in `core/indicators.py` (`ema()` is SMA-seeded, *not* Pine `ta.ema` parity; `stdev()` is O(n) via cumulative sums) and shipped as series by `tools.indicator_series`; `panes.js`/`main.js` only draw them. MACD's signal is computed on the finite tail, like the RSI SMA. The magnet snaps a new anchor to the bar's nearest O/H/L/C — the one place a drawing's price is adjusted, and it is a lookup, not a computation.
  - **Lightweight Charts 5.3.0** removed the v4 per-type helpers: use `chart.addSeries(LightweightCharts.CandlestickSeries | LineSeries | HistogramSeries, opts)` and `LightweightCharts.createSeriesMarkers(series, markers)` (create the handle once, then `.setMarkers(next)`). All of those were verified present on the standalone UMD global.

## Quick run commands

```bash
# All tests — numpy + pytest (+ aiohttp/websockets/mcp/anthropic for the wiring tests); 399 pass, 4 deselected with -m "not live" (unfiltered: 400 passed, 3 skipped; the 4 `live` tests need network)
python -m pytest tests/ -q -m "not live"
ANTHROPIC_API_KEY=... python -m pytest tests/evals -q      # 3 live coach evals, cost money

# Journal CLI (pass each line as ONE quoted string on PowerShell)
python -m break_signal.journal add "SOL 4H long 231.5 sl 225 tp 245 #breakout -- clean retest"
python -m break_signal.journal close "1 244 win hit TP #hit_tp"
python -m break_signal.journal stats
python -m break_signal.journal report --dry-run          # --narrative needs the API key
python -m break_signal.journal memories list
python -m break_signal.journal backup                     # data/backups/journal-<stamp>.db + .md
python -m break_signal.journal ask "how are my 4H breaks?"   # needs the API key

# Backtest replay — --exchange binance works where OKX is blocked; --to-journal stores the signals
python -m break_signal.backtest.replay --symbol SOL-USDT-SWAP --tf 1D --limit 500 --out signals.csv --to-journal

# M6 hit-rate report. --days (NOT --limit) when comparing timeframes: a bar count spans a
# different period on each. -c config.yaml uses your tuned params instead of the defaults.
python -m break_signal.backtest.report --exchange binance \
    --symbols "SOL-USDT-SWAP,BTC-USDT-SWAP,ETH-USDT-SWAP" --tf "1D,4H" \
    --days 730 --rr 2 --horizon 30 --out BACKTEST_REPORT.md

# Service — watchers + telegram bot + report scheduler + nightly backup + web (dashboard/webhook)
pip install -r requirements.txt            # + requirements-ai.txt for the coach
cp config.example.yaml config.yaml         # secrets, telegram_bot.allowed_chat_ids, ai.enabled, web.enabled
python -m break_signal -c config.yaml      # dashboard at http://127.0.0.1:8787/ when web.enabled

# Deploy (Pi 5)
AI_ENABLED=1 ANTHROPIC_API_KEY=... docker compose up -d --build
```

## Current state

**Repo:** https://github.com/embrizo/Trading_Journal — `main`, everything pushed and in sync.
Moved there on 2026-09-22 with all history (`git remote set-url` + push, 27 commits at the time);
the previous remote https://github.com/embrizo/Break_Signal is **archived** (read-only, last
commit `0395b42`, an ancestor of what is on the new repo). Another clone still pointing at the old
URL will fail on push rather than diverge — repoint it with
`git remote set-url origin https://github.com/embrizo/Trading_Journal.git`.

**Milestone status (corrected):**

| # | Milestone | Status |
|---|---|---|
| M1 | Pine indicator draws lines | Done (not visually verified on TradingView by user) |
| M2 | Pine break alert fires (user verifies) | Waiting — user must load it |
| M3 | Rules tuned | Blocked on M2 |
| M4 | Python core + tests reproduce Pine lines | Done — 20 tests pass on synthetic data |
| M5 | Telegram+Discord alerts live from Pi 5 | In progress — data layer done, REST + WS both verified live; only notify (needs secrets) not yet run |
| M6 | Backtest report | Replay runs on live data (12 signals/500 bars); multi-symbol hit-rate *report* not yet produced |
| M7 | Multi-symbol + 24/7 Docker deploy | Docker files exist; not deployed |

**What's real vs. claimed:** `core/`, `data/`, `notify/`, `render/`, `backtest/replay.py`, tests, Docker files, config example all exist and are committed. REST + WS data paths verified live; only the notify path (needs real secrets) is unexercised.

## Environment notes

- Two dev machines have touched this repo: `C:\Users\Pattapon\...` (sessions 3–4, OKX reachable) and `C:\Users\embri\...` (sessions 1–2, 5; `python` on PATH = hermes-agent venv, Python 3.11.15, has numpy, pytest, aiohttp, mcp 1.26, pydantic, yaml — NOT anthropic, pandas, mplfinance).
- **On the `embri` machine OKX is DNS-blocked** (`www.okx.com`, `aws.okx.com`, etc. resolve to nothing — ISP block). `market_snapshot`, `replay.py`, and the watcher cannot fetch there without a VPN; the MCP tool returns a clear `error` in that case. Everything journal-side works offline.
- Core + journal tests run with just numpy + pytest. `aiohttp`, `websockets`, `pandas`, `mplfinance`, `matplotlib` are needed for the full service; `mcp` for the MCP server (`pip install -e .[ai]`).
- **Session 7 machine (`D:\etc\Program\7Days\Trading_Journal`)**: bare `python`/`pip` on PATH is the **hermes-agent venv** — another tool's environment. Don't install into it (session 7 did, early on: pandas, mplfinance, matplotlib, anthropic — additive, but it shouldn't happen again). Use the project venv instead: `.venv\Scripts\python` (gitignored), built with `python -m venv .venv` + `.venv\Scripts\python -m pip install -e ".[ai,dev]"`; 278 tests pass there on websockets 16 / google-genai 2.25. `.claude/launch.json` still says `python` (hermes); point it at `.venv\Scripts\python` if the service should run on the pinned versions. OKX returns 403 here too.
- **`/chart` dev environment (session 13).** Run the service from a worktree with `PYTHONPATH=src` (`python -m break_signal -c config.yaml`). OKX is DNS-blocked on the dev machine, so `exchange: binance` is the fallback. **`PEPE-USDT-SWAP` cannot be charted against Binance**: Binance lists PEPE as `1000PEPEUSDT` and `to_symbol()` does not produce that — a pre-existing gap affecting PEPE, SHIB, BONK and similar 1000x-quoted coins. The `ClientConnectorDNSError ... www.okx.com` in the log is the watchlist price feed polling OKX regardless of `exchange` — harmless.

## Next steps

**Owed live check (session 13) — equity curve CONFIRMED (2026-12-04):** the **equity-curve panel
renders on `/` with real data** on the GCP VM, from a screenshot the user showed of the live
dashboard — the curve ramps and plateaus at the ALL-TIME `total R` (86.71 over 12 trades), i.e. the
real `setData(equity_curve…)` path, not the synthetic points session 13 injected from the console.
The watchlist and one-shot price-alerts panels (#16 SOL, #10 TAO armed) are live there too, and
candles + 6 engine trendlines + markers rendered on ZEC 1D. **Settled (2026-12-13, session 15):**
the VM now runs the current build — `/chart` with the 14 drawing tools, Fib/Gann and MACD is live
on it (see the session-15 log). The build on 2026-12-13 15:08 UTC was the first to carry the whole
post-session-13 chart arc; before it the VM had been on a 2026-10-26 image for ~7 weeks.

**Next big thing — `/chart` → more TradingView-like** ([`CHART_UI_PLAN.md`](CHART_UI_PLAN.md),
2026-12-13). A phased roadmap, ordered by ROI÷effort: **Phase A** grouped drawing rail with flyouts
+ keep-drawing / lock / undo-redo / object-tree / per-object settings; **Phase B** ~25 new drawing
kinds (trend-line family, shapes, annotations, long/short position, fib/gann extras, patterns);
**Phase C** chart-type switcher (Heikin-Ashi et al. computed in Python), symbol-search modal,
status-line change %, settings dialog, % / auto / invert scale, bottom range tabs; **Phase D**
richer `style` persistence. Every new kind follows the four-place lockstep (primitive → `KINDS` →
rail → DB CHECK migration + `web.DRAWING_KINDS`); all maths stays in `core/indicators.py`/`analytics.py`.
**Phase A1+A3+A4+B1 shipped (2026-12-14, session 16, commit `7f569b6`)** — grouped flyout rail,
keep-drawing / lock / clear-all, undo/redo, and the trend-line family (extended, hray, crossline,
infoline, trendangle; DB v6). Browser-verified, **not yet deployed to the VM**. Remaining: Phase
A2/A5/A6, the rest of Phase B, and Phases C–D.

0. **Journal + AI coach — all code done (J0–J6, 2026-09-20); Gemini backend done (commit `24aa7a5`).** **Live checks still owed:** (a) `.mcp.json` loads in a fresh Claude Code session (confirmed 2026-09-20); (b) ~~a real LLM call~~ **`/ask` done 2026-09-23**; **`/review` and the weekly narrative done 2026-09-24** on Gemini, against a scratch copy of the journal (one trade closed there so there was something to review). Only the Anthropic path (`ai.provider: anthropic`) is still untested live; (c) ~~Telegram bot~~ **mostly done 2026-09-23** — `/help` and `/trade` verified live over a real bot token; send `/stats` once to close it out; (d) OKX from a machine where it isn't blocked (403/DNS-blocked on two different machines/ISPs so far — `exchange: binance` is the working fallback); (e) Pi: `docker compose up -d --build`, open `http://<pi>:8787/`.
0b. ~~WS idle timeout~~ — **done 2026-09-24.** `binance_ws.IDLE_TIMEOUT_S = 60` (klines push every ~250 ms) and `okx_ws.IDLE_TIMEOUT_S = 90`, the latter counted from the last message of *any* kind, pong included, so an unanswered ping can no longer keep a mute socket alive for ever. Both raise `ConnectionError` into the existing reconnect/backoff and log a warning naming the silence. 5 tests drive a fake socket that connects and then says nothing.
1. **Discord webhook** — same pattern as Telegram: `channels.discord.enabled: true` + `webhook_url` from a channel's Integrations → Webhooks, then confirm a real break posts. Not yet done; Telegram is verified, Discord isn't. Completes M5 once both are live. *(REST + WS data paths already verified live 2026-09-07.)*
2. **User action: load Pine indicator on TradingView** — verify auto lines match the reference screenshot; tune `pivotLen`/`atrBreak` (M2/M3). Copy winning tuning into `config.example.yaml` `params:` for parity.
3. **Deploy** — Pi 5: `docker compose up -d --build`; point `./data` (state dir) at an SSD/USB.
   Cloud alternative in [`DEPLOY_GCP.md`](DEPLOY_GCP.md) (session 9): a free-tier GCP e2-micro
   runs the same compose stack — **now running live end-to-end** (sessions 10–11): 9 OKX watchers
   + Gemini coach + public read-only dashboard on `:8787`. Remaining: confirm free-tier billing
   stays ~$0, and exercise a live price-alert fire to Telegram. Pi path still not run.
4. ~~M6 backtest report~~ — **done 2026-09-24.** `backtest/report.py` + [`BACKTEST_REPORT.md`](BACKTEST_REPORT.md): **`--days 730`** × SOL/BTC/ETH × 1D/4H on Binance, 743 judged signals over one shared 2-year window. **The defaults are not SOL-specific** — the three markets behave alike, which was the question. The finding that matters is the **timeframe split: 1D PF 1.65–2.27 (win 45–56%, +0.35 to +0.56R) against 4H PF 0.96–1.21 (win 33–38%, −0.03 to +0.13R)**, and SOL 4H is outright negative (−5.11R over 189 signals). 4H is break-even at best before costs, which fees/funding would erase — the 4H watch was dropped on this. Caveats live in the report (neutral proxy exit, not a strategy; no costs; one regime; compare rows only when their windows match). **Use `--days`, never `--limit`, to compare timeframes** — see the code-review note in the session log.
5. ~~Optional Phase 3 dashboard~~ — **built in J6** (aiohttp, not FastAPI: one server shared with the Pine webhook). Since 2026-09-23 it can also *write* — `web.write_token` enables a command bar taking the CLI's one-line syntax. See the J6 entry and `README.md`.
6. ~~Push `main`~~ — long done; the repo moved to https://github.com/embrizo/Trading_Journal on 2026-09-22 and is pushed after every session.
8. **Break-and-retest signal — R0 + R1 built, R2 says it's a wash (keep OFF)** ([`RETEST_SIGNAL_PLAN.md`](RETEST_SIGNAL_PLAN.md), plan 2026-10-10). A second, higher-conviction event (`retest_up`/`retest_down`): after a break, price pulls back to the flipped line, tags it, and closes back on the breakout side. The one architectural cost is a new middle state in the line lifecycle — a break is terminal today (`mark_broken` drops the line the same bar), so a `PENDING_RETEST` record keeps the broken line's frozen geometry `(ts_ref, value_ref, slope)` for `retest_window` bars. Downstream is cheap: new `event` string, no journal migration, `signal_history`/`footer`/coach already filter by event. Off by default; R2 backtest (break vs retest across SOL/BTC/ETH) decides whether it goes live, same as the 4H call. Decisions resolved: minimal hold (wick tags + close holds, `retest_reject_body` toggle ships off), no volume filter on the retest leg.
   - **R0 done (2026-10-10, session 12, commit `275ca96`):** `core/retest.py` (`PendingRetest`, `RetestResult`, `check_retests`), six `Params` fields, `State.pending_retests` table + add/read/retire, `Engine.evaluate(pending=...)` branch returning `EngineResult.retire`, `event`/`_ARROW` strings, commented `config.example.yaml`. 11 synthetic tests in `test_retest.py`. **Correction vs §2 plan:** the window is `b < i ≤ b+window` — `age > window` expires *before* any tag check, so a late bar can't fire a retest (plan's naïve `age >= window` was off-by-one both ways).
   - **R1 done (2026-10-10, session 12, commit `01160a6`):** `watcher._on_close` loads pendings (only when `use_retest`), passes them to `evaluate`, dispatches retest signals through the existing `_journal_signal` → `_dispatch` path, applies the retire list, and arms a pending on every break (frozen geometry `value_ref=sig.line`, `slope=line.slope`, `broke_ts=` break bar ts). A retest signal **bypasses the `is_broken` dedupe** (its line is broken by definition) and is not re-marked/re-armed — that was the one real gotcha. `backtest/replay.py` reconstructs pendings the same way as it walks. 4 flow tests in `test_retest_flow.py`. **Verified on live Binance SUI 4H** (OKX blocked here): `use_retest=False` → same 44 breaks; `use_retest=True` → +17 `retest_up` +11 `retest_down`, each after its break on the same `line_id`. **Note for R2:** 28 of 44 breaks produced a retest (~64%) — the minimal rules are permissive; whether that's edge or noise is exactly R2's question.
   - **Not armed on startup:** `_prime_broken` marks historical breaks as broken but does **not** arm pendings for them (it would need the real break bar's ts, which a single last-bar evaluate doesn't give). Live-armed pendings persist in the `pending_retests` table across restarts, so only a break that fired *during downtime* is missed — best-effort, same posture as `broken_lines` priming.
   - **R2 done (2026-10-12, session 12) — verdict: a wash, keep off.** `backtest/report.py` splits break vs retest by `event` (`--retest` flips `use_retest`); [`RETEST_BACKTEST.md`](RETEST_BACKTEST.md) is Binance SOL/BTC/ETH × 1D/4H over a shared 2-year window. **Both legs floored at `atr_break` (0.30×ATR).** That floor is the whole story: the first (unfloored) pass scored the retest at PF 0.91 / −0.07R, which a `/code-review` correctly flagged as a measurement bias — a retest can close on the line (`retest_hold_buf` 0), giving near-zero risk whose target+stop land in one bar and score as an ambiguous loss (70 of 399). Floored, it's honest: **pooled break→retest win 38%→37%, PF 1.16→1.17, expectancy +0.10R→+0.10R, on 37% as many signals, ambiguous 70→7.** The retest ties the break per trade — it is **not** higher-conviction, just rarer (lower pooled DD 17R vs 46R, but mostly because it trades less). One per-market standout: **ETH 4H retest n=82 PF 1.31 +15.33R vs ETH 4H break PF 1.10**; BTC 1D retest 71%/PF 4.25 but n=7. **`use_retest` stays off** — it doesn't beat the break, so no live slot, but it is no longer disqualified. Also fixed en route: `evaluate` mapped `retest_up` to SHORT (only `break_up` was LONG).
   - **R2b done (2026-10-12) — the stricter variant, `retest_reject_body=true`.** The one deliberate test (require a rejection candle; no sweep). First config where the retest **beats** the break pooled: win 38%→40%, PF 1.16→**1.30**, expectancy +0.10R→**+0.18R**, DD 46R→15R, on 259/754 signals. 4H mixed: **SOL 4H flips 0.94(−7R)→1.65(+26R, n=73)**, **ETH 4H 1.10→1.33(+17R, n=85)**, but **BTC 4H 1.16→0.90(−5.7R, n=85)**. The pooled win is almost all SOL 4H — not a robust cross-market edge — and it's cost-free/single-regime. **Decision: still off.** Documented in `RETEST_SIGNAL_PLAN.md` §R2b with the reproduce command. Deliberately did NOT sweep further knobs (that's the §9 over-fit trap). If ever revisited: model fees/funding first, then SOL+ETH 4H only.
   - **R3/R4 not worth doing** until a variant clears R2 *net of costs*. Engine/watcher/replay/backtest all support the retest; it is simply off by default. **Nothing more to build here.**
7. **Tighten the backtest if you lean on it further** — the exit rule is a neutral proxy, and costs are still not modelled. `--rr` / `--horizon` sweeps would show how sensitive the 1D edge is; fees + funding would show whether 4H is merely break-even or actually negative net. Neither is built.

## Session log

### Session 17 — 2026-12-14 (chart review fixes + watchlist/link + GCP redeploy, Claude Code desktop, D: clone)
**In one line:** pulled session-16's `/chart` arc into the `D:` clone, fixed 5 code-review findings on it
plus two watchlist/navigation issues, pushed, and redeployed `f078fef` live to the GCP VM.

- **Pulled `fa5d7c0 → 3cc3ff2`** into the `D:` clone (the session-16 TradingView-chart arc: `chart/` ES
  modules, ~20 drawing primitives, drawings DB v4–v6, +8.4k lines; `D:` had been ~29 commits behind).
- **Code review of the `3cc3ff2` delta** (high effort, 8 angles). Backend migrations/handlers and all ~20
  primitives were sound; 5 findings reported and all applied (commit **`5f677cc`**):
  - `drawings.js`: a failed **drag-persist** now rolls back the moved anchors, not just style (tracks
    `_savedPoints` as the committed baseline, seeded on adopt/commit) — canvas no longer silently diverges
    from the stored row until a reload.
  - `main.js`: a closed trade with **null `r_multiple`** (stop moved past entry, or no SL) draws neutral,
    not as a red loss; and `state.candleByTime` is cleared on a failed load so the magnet can't snap new
    anchors to the previous instrument's bars.
  - `web.py`: `/api/drawings` add now validates **point count against each kind's arity** (`_KIND_POINTS`),
    rejecting a drawing that would store but never paint.
  - `fib.js`: `render()` builds the level rows from the already-computed `levels()` (was computing it twice/frame).
- **Two chart UX fixes** (commit **`f078fef`**):
  - **Watchlist row click "did nothing"** (root cause): `watchlist.js` rebuilt `#wl-body` innerHTML on every
    poll (~5s), so a `<button>` replaced between pointerdown/up ate the click. Rows now **update in place**
    (price / % / active); the set is rebuilt only when symbols change. Verified live: a row ref survived a
    poll cycle and still charted.
  - **Dashboard → `/chart` link:** new "Chart ↗" button in the dashboard header whose href tracks the current
    symbol/tf. (The ask to add/delete symbols *on* `/chart` was dropped — both pages already share
    `/api/watchlist`; editing stays on the dashboard, which needs `web.write_token`.)
- **Deployed from the `D:` clone.** Installed the **Google Cloud CLI on the `D:` machine** (`~/google-cloud-sdk`,
  signed in as `3mbr1z0@gmail.com`). Gotcha: `gcloud auth login` wrote only *legacy* creds and left
  `credentials.db` empty (`auth list` → "No credentialed accounts"); moving aside the empty
  `credentials.db`/`access_tokens.db` forced gcloud to re-migrate the legacy refresh token, after which
  `print-access-token` worked. **gcloud ssh logs in as `pattapon` here** (not `g3mbr1z0`), so git ran as
  `sudo -u g3mbr1z0`. **Windows→gcloud `--command` mangles pipes, braces, spaces and nested quotes** (the
  `cmd.exe` wrapper in `gcloud.cmd`) — so the build was driven via an **`scp`'d `/tmp/vm_deploy.sh`** (LF
  endings) rather than an inline `nohup` one-liner. The slow-build nohup+poll pattern from session 15 still holds.
- **Deploy + verify:** VM `git pull` `3cc3ff2 → f078fef` → `sudo AI_ENABLED=1 docker compose up -d --build`
  (detached). New container **`de0e7e5424a7`** (was `8c0ef6918af5`), all symbols backfilled 500 candles +
  OKX-subscribed (SUI one transient 429 retry), web serving. Confirmed the **served** `watchlist.js` has
  `updateRow`/`rebuild` and the **served** dashboard has `openchart`. `config.yaml`/`.env` untouched; scanner
  probes for `/config.yaml` + `/.env` 404'd. Live at `http://35.254.147.164:8787/` + `/chart`.
- **Not done:** no live price-alert fire exercised; the Pi path still not run; `G:` clone not yet pulled to `f078fef`.

### Session 16 — 2026-12-14 (/chart Phase A1/A3/A4 + B1, Claude Code desktop)
**In one line:** first slice of the `CHART_UI_PLAN.md` TradingView-parity roadmap — a grouped flyout
drawing rail, keep-drawing / lock / clear-all and undo/redo, plus five trend-line-family drawing kinds.

- **B1 — trend-line family (DB v6):** `extended` (infinite line both ways), `hray` (horizontal ray +
  price-axis label), `crossline` (full H+V cross), `infoline` (trendline + Δ/%/bars/angle chip) and
  `trendangle` (trendline + angle chip). New primitives under `static/chart/primitives/`; registered
  in `drawings.js KINDS` and `web.DRAWING_KINDS`; `_migrate_v6` widens the `drawings` CHECK (same
  table-rebuild as v4/v5, guarded by `'trendangle' in sql`). The info readouts are on-canvas screen
  geometry like `measure`, computed in JS — not journal metrics, so the analytics-only rule holds.
- **A1 — grouped rail:** `toolbar.js` became a category/flyout state machine; the flat 15-button rail
  is now Cursor + **Trend lines** + **Fib & Gann** flyout groups + rect/text/measure. A category
  button mirrors its last-used tool's icon (TV behaviour). `{active,set}` / `onTool` and read-only
  gating unchanged. (`#rail` lost `overflow-x:hidden`, which had clipped the flyouts; z-index→3.)
- **A3 — keep-drawing / lock / clear-all** top-bar toggles (gated in `commitDraft`, the cursor
  pointerdown, and the Delete handler; `state.keepDrawing` / `state.locked`).
- **A4 — undo/redo** (`history.js`): a bounded command stack over add/move/style/remove, replayed
  through the store's existing POST path, with an id-remap across both stacks when a re-add gets a new
  row id. Ctrl+Z / Ctrl+Y + two top-bar buttons; clear-all and a symbol/tf load reset the stacks.
- **Latent bug fixed in `base.js`:** the `pointToPixels` logical fallback passed a *fractional* logical
  to v5's `logicalToCoordinate`, which returns 0 — so any non-bar-aligned anchor projected to x=0.
  Normal drawing never hits it (clicks snap `ts` to a bar), but it now interpolates between the two
  bracketing integer logicals (exact for uniform bar spacing; also covers the past-the-last-bar case).
- **Tests:** the five new kinds round-trip the handler + DB CHECK (`test_drawings_api`), and the
  grouped rail + controls + history module are on the page (`test_chart_page`). **418 passed, 4 deselected.**
- **Verified in a browser** (binance feed, local :8799): the flyout rail, all five B1 tools rendering
  with correct readouts (`infoline +35.000 (+36.84%) 112b 15°`, `trendangle 13°`), and draw→undo→redo
  round-tripping, console clean. **Not deployed to the VM** (needs `docker compose up -d --build`).

### Session 15 — 2026-12-13 (deploy the /chart arc to the GCP VM, Claude Code desktop)
**In one line:** pushed the whole post-session-13 `/chart` arc to GitHub and rebuilt it live on the
GCP VM — the dashboard and `/chart` on `35.254.147.164:8787` now run the 14-tool build.

- **The chart work had never been pushed.** Local `main` was **29 commits ahead** of `origin/main`
  (`fa5d7c0`), i.e. the entire `/chart` arc (planning `f0a0391` → Fib/Gann `bb7130c`) plus the
  session-14 handoff commit lived only on the `G:` clone. A fast-forward `git push` put them on
  `origin` (`→ 69a18c0`). The handoff's "everything pushed and in sync" was stale.
- **Credential gotcha:** the machine's Git Credential Manager was logged in as `safetyenvisoft-byte`
  (no write access) → `git push` 403'd. Fixed with `gh auth setup-git` so git uses the `gh` CLI's
  token, which is authed as `embrizo` (the repo owner, `repo` scope). This is a persistent change to
  the global git credential helper on the `G:` machine — benign, routes GitHub creds through `gh`.
- **The VM.** Instance `break-signal`, zone `us-central1-a`, **project `tradingjornal-510506`** (not
  the gcloud default `hidden-capsule-n6tp2`, whose Compute API isn't even enabled — so pass
  `--project=tradingjornal-510506` to every `gcloud compute` call). SSH as `gcloud compute ssh
  break-signal --zone=us-central1-a --project=tradingjornal-510506`. **The repo lives at
  `/home/g3mbr1z0/Trading_Journal`** (owner `g3mbr1z0`), *not* under the `embri` login gcloud ssh
  gives you — run git as `sudo -H -u g3mbr1z0 git …` and docker as `sudo docker …` (embri has
  passwordless sudo; g3mbr1z0 owns the compose project either way since it is named by the dir).
- **Deploy:** `git pull --ff-only` (public repo, no auth needed) → `sudo AI_ENABLED=1 docker compose
  up -d --build`, run detached with `nohup … >/tmp/deploy.log 2>&1 &` and polled, since the e2-micro
  build takes ~6 min (base deps 93s, AI deps 176s — anthropic 1.17 / google-genai 2.34 / mcp 1.30 —
  COPY src/ 4s, **image export/unpack 302s** on the standard disk). New image `break-signal:latest`
  717 MB; **container recreated 2026-12-13 15:08 UTC** — the old container kept running through the
  build, so downtime was only the few-second recreate.
- **Verified live:** container came up clean — `9 watcher(s) + telegram bot + report scheduler +
  nightly backup + price feed + web :8787`, `writes enabled at /api/drawings`, all 9 OKX watchers
  backfilled and subscribed (**OKX works from GCP**; the VM stays `exchange: okx`, transient 429s on
  the simultaneous backfill retried fine), no traceback, schema v4/v5 drawing migrations ran on the
  production journal without error. `http://35.254.147.164:8787/chart` renders on OKX SOL 1D with the
  **14 drawing tools + measure, Indicators (EMA/BB/MACD), Fib/Gann, LWC 5.3.0**, the S/R table, the
  13-symbol live watchlist, and **a clean console**. `/tmp/deploy.log` left on the VM (harmless).
- **Not done:** `config.yaml`/`.env` on the VM were untouched (gitignored, preserved). The Pi path is
  still not run. No live price-alert fire exercised this session.

### Session 14 — 2026-11-27/28 (`/chart` follow-up; reconstructed from commits on 2026-12-04)
**In one line:** three commits after the session-13 merge finished the TradingView-parity pass on
`/chart` — a right-hand watchlist + S/R table + top-bar tools, then more drawing tools + EMA/BB/MACD
studies + magnet/log/hide controls, then the Fib/Gann menu with that work's own code-review fixes.
**This entry was written on 2026-12-04 from the commits themselves; the work was not logged when done.**

- **`d047d14` — watchlist panel, S/R table, TV markers, top tools (2026-11-27).** New `watchlist.js`
  (the dashboard's `/api/watchlist` rendered symbol / last / 24h %, a row click charts it; **read-only
  here**, add/remove stays on the dashboard; hidden under 860px) and `levels.js` (the snapshot's engine
  lines as a Side / Level / Touch / xATR table at axis precision, nothing computed client-side). Break
  markers now carry the touch count (`"4T"`) like the Pine glyph, not the internal id. Top-bar icons:
  fit-all, save PNG (`chart.takeScreenshot`), fullscreen. `#chart` shrinks 240px for the panel;
  `autoSize` handles the resize. 401 passed, 3 skipped.
- **`87428ac` — more drawing tools, indicators, controls (2026-11-27).** Drawing: `vline` (1-anchor),
  `arrow` (2-anchor + head), `channel` (the first 3-anchor shape — parallel channel with fill), in
  `KINDS` + the rail; **schema v4** (`_migrate_v4`) widens the `drawings.kind` CHECK and `web.DRAWING_KINDS`
  matches. Indicators: `core/indicators.py` gains `ema()` and `stdev()` (**no math in JS**),
  `tools.indicator_series` emits `ema20/ema50/bb_*/macd/macd_signal/macd_hist`; `panes.js` makes the EMA/BB
  price-pane overlays + a 4th MACD pane, all hidden, with an "Indicators" dropdown toggling each. Controls:
  magnet (snap new anchors to the bar's nearest O/H/L/C), log/linear scale, hide/show all drawings.
  Verified live on SOL 1D. 408 passed, 3 skipped.
- **`bb7130c` — Fib/Gann tools + the 7 code-review fixes (2026-11-28).** New primitives `fibext` (3-anchor
  trend fib extension), `fibtime` (fib time zones), `pitchfork` (Andrews median + two parallels), `gannfan`
  (angle rays), `gannbox` (ratio grid); `base.js` gains the shared `rayToEdge()`. **Schema v5** (`_migrate_v5`)
  widens the CHECK again; the rail is now scrollable. Fixes worth keeping: hide-drawings now persists across
  a reload (flag on `state`, `loadChart` re-detaches when set); the MACD pane is created-on-enable /
  removed-on-disable so it never sits open+empty (**v5.3.0 cannot collapse a rendered pane** — see the
  `/chart` conventions); `stdev()` is O(n) via cumulative sums; `ema()`'s docstring no longer claims Pine
  `ta.ema` parity (SMA-seeded); MACD line recoloured `#a78bfa` to differ from EMA 50 (`#4cc9f0`). Verified
  live (Gann fan + pitchfork on BTC 1D). 413 passed, 3 skipped.

### Session 13 — 2026-11-27 (worktree `tradingview-chart`, Claude Code desktop)
**In one line:** built a TradingView-style `/chart` page (three panes, seven persisted drawing tools, coach read access) on Lightweight Charts 5.3.0, then migrated the live dashboard off 4.2.0 so there is one library version.

- **`/chart`:** candles + volume + RSI panes, crosshair OHLC legend, engine trendlines and signal/trade markers, seven drawing tools (trendline, hline, ray, rect, fib, text, measure) persisted per symbol and timeframe, read-only degradation without `web.write_token`, keyboard shortcuts and a style picker. Modules are listed under Architecture summary; the decisions future sessions must not re-open are under Key implementation notes ("`/chart` conventions").
- **Backend:** `drawings` table, `GET/POST /api/drawings`, and the read-only `journal_drawings` coach tool (`Tools.drawings()`).
- **Dashboard migration (the one risky step — `dashboard.html` is live on the GCP VM):** `/` moved from Lightweight Charts 4.2.0 to 5.3.0. `addCandlestickSeries` / both `addLineSeries` call sites (engine trendlines and the equity curve) became `addSeries(...)`; `candles.setMarkers` became one `createSeriesMarkers` handle (`candleMarkers`) created at startup and updated on each reload. `test_page_and_api` now demands `lightweight-charts@5.3.0` and no `addCandlestickSeries`. Verified in a browser on SOL 1D: candles, 5 trendlines and 17 signal markers render, console clean. The equity curve had no data on the dev journal (0 closed trades), so its series was exercised with synthetic points injected from the console. **Deploying this to the VM needs `docker compose up -d --build`** (the image bakes `src/` in), and a hard refresh.
- **Whole-branch review + single fix wave (end of session 13).** No Critical and no security
  findings. The fix wave landed four commits: `tf` is now canonicalised at the API edge by
  `config.canon_tf` (so `/chart?tf=1h` and `1H` cannot address two different `drawings` rows, and
  `/api/chart` answers **400, not 500**, for a bar `bar_seconds` does not know — `1M`/`3M` are OKX
  *monthly* bars this table deliberately does not cover, which is why `canon_tf` folds case for
  H/D/W but **not** for the lower-case minute `m`); the RSI pane is pinned 0-100 so its 30/70
  guides cannot drift off-screen; `HLine.hitTest` is bounded in x so a press on the price axis
  rescales instead of grabbing a level; `loadChart` carries the same generation guard
  `DrawingStore` uses; and `/`'s `precisionFor` now shares `tools.price_decimals`' piecewise rule
  instead of its own staircase. Each of those four was verified in a browser **with a negative
  control**. Dragging `Ray`, `Rect` and `Text` — the three the ledger left owed — was exercised
  and each persisted and matched after a reload.
  - **Do not try to hide an empty pane price scale.**
    `chart.priceScale('right', pane).applyOptions({visible: false})` throws `Value is null` inside
    v5.3.0 and blanks the whole chart. Volume and its MA therefore sit on the volume pane's own
    right scale rather than a named overlay.
- **Not done:** `PEPE`-style 1000x symbols still cannot be charted on Binance; Subresource
  Integrity on the two CDN script tags was deliberately left to the user (a wrong hash breaks both
  pages). The other deferred minors were triaged SHIP AS IS.
- **Tests:** full suite `-m "not live"` 399 passed, 4 deselected (396 before the fix wave).

### Session 12 — 2026-10-10 (G: clone, Claude Code desktop)
**In one line:** started building the break-and-retest signal from
[`RETEST_SIGNAL_PLAN.md`](RETEST_SIGNAL_PLAN.md) — R0 (pure core, off by default) landed and
tested; R1 (watcher/replay wiring) under way.

- **R0 — core retest engine (commit `275ca96`).** New `core/retest.py` mirrors
  `core/breakout.py`: `PendingRetest` freezes the broken line's geometry
  `(ts_ref, value_ref, slope)` at break time and recomputes the line value per bar from
  timestamps, so it never calls `build_lines` and survives the anchor pivots aging out.
  `check_retests` resolves one confirmed bar per pending to `retested` / `invalidated` /
  `expired`. Six `Params` fields (`use_retest=false`, `retest_window=12`, `retest_touch=0.25`,
  `retest_hold_buf=0.0`, `retest_invalidate=0.30`, `retest_reject_body=false`), a
  `State.pending_retests` table (add/read/retire, survives restarts like `broken_lines`), the
  `Engine.evaluate(pending=...)` branch (runs only when `use_retest`; returns `EngineResult.retire`),
  the two `event` strings + `_ARROW` lines, and the params shipped commented in
  `config.example.yaml`. **Zero behaviour change when off** — the engine does nothing new unless
  `use_retest` and pendings are both present.
- **Off-by-one caught while building:** the plan's §2 window is `b < i ≤ b+window`, but a naïve
  `age >= window` expiry both expired a bar early and could let a tag fire *after* the window.
  Restructured so `age > window` expires outright before any tag check; `age ≤ window` stays
  eligible. Locked by `test_window_boundary_last_bar_still_eligible`.
- **Tests:** 11 in `test_retest.py` — clean retest fires one signal; pullback-through →
  invalidation; run-away → expiry; symmetric support case; frozen geometry correct with no pivots
  in the series; window boundary (12 eligible / 13 expires); carry-over; `reject_body` toggle;
  engine on/off gate; State round-trip. Full suite **335 passed, 3 skipped**.
- **R1 — watcher + replay wiring (commit `01160a6`).** `watcher._on_close` now loads pendings
  (only when `use_retest`), feeds them to `evaluate`, dispatches retest signals through the same
  `_journal_signal` → `_dispatch` path a break uses, applies the engine's retire list, and arms a
  pending on each break. The one real gotcha: a retest signal's line is already broken, so it must
  **bypass the `is_broken` dedupe** that gates breaks (otherwise it would be silently dropped) and
  must not be re-marked/re-armed. `replay.replay_signals` reconstructs pendings identically as it
  walks the growing window. Off by default → byte-identical to the old break-only paths.
  **Verified on live Binance SUI 4H:** `use_retest=False` → the same 44 breaks (23↑/21↓);
  `use_retest=True` → +17 `retest_up` +11 `retest_down`, each firing after its break on the same
  `line_id`. 4 flow tests in `test_retest_flow.py`. Full suite **339 passed, 3 skipped**.
- **Deliberately not done:** startup priming does *not* arm pendings for breaks that happened
  during downtime (no reliable break-bar ts from a single last-bar evaluate); live-armed pendings
  persist across restarts regardless.
- **R2 — the empirical case + verdict (commits `adc5850`, then the risk-floor fix).**
  `backtest/report.py` splits break vs retest by `event` (a `--retest` flag flips `use_retest` via
  `dataclasses.replace`); break-only output is byte-identical so the existing report tests are
  untouched. [`RETEST_BACKTEST.md`](RETEST_BACKTEST.md) is Binance SOL/BTC/ETH × 1D/4H over a shared
  2-year window. **The first pass read "retest loses" (PF 0.91, −0.07R) — and a `/code-review` of this
  very work caught why:** a retest can close on the line (`retest_hold_buf` 0), so its risk→0 and its
  target+stop fall inside one bar, scored as an ambiguous loss (70 of 399 retests). Flooring **both
  legs at `atr_break` (0.30×ATR)** — a break always clears it; the floor only drops degenerate retests —
  fixed the bias. Honest result: **pooled break→retest is a wash — win 38%→37%, PF 1.16→1.17,
  expectancy +0.10R→+0.10R, on 37% as many signals, ambiguous 70→7.** The retest matches the break per
  trade; it is **not** higher-conviction, just rarer (pooled max-DD 17R vs 46R, mostly because it
  trades less). Standout: **ETH 4H retest n=82 PF 1.31 +15.33R vs break PF 1.10**; BTC 1D retest
  71%/PF 4.25 but n=7. `use_retest` **stays off** — no live slot (doesn't beat the break) but no longer
  disqualified. Fixed en route: `evaluate` mapped `retest_up` to SHORT (only `break_up` was LONG).
- **R2b — the one stricter variant, `retest_reject_body` (documented, not committed to live).** Ran
  the single quality filter the plan ships (rejection candle), once, no sweep. First time the retest
  beats the break pooled: PF 1.16→**1.30**, expectancy +0.10R→**+0.18R**, DD 46R→15R on 259/754 signals.
  But on 4H it's mixed and the pooled win is **almost entirely SOL 4H** (0.94→1.65, +26R) with ETH 4H
  improving (1.10→1.33) and **BTC 4H going negative** (1.16→0.90). One market, one regime, no costs —
  so `use_retest` **stays off**; the result is recorded in `RETEST_SIGNAL_PLAN.md` §R2b with the repro
  command. Deliberately stopped there rather than sweeping more knobs (§9 over-fit trap).
- **The `/code-review` (high) on the retest feature** returned 7 findings; the risk-floor one (#1) was
  the real prize — it had quietly produced a wrong R2 verdict. Fixed #1 (risk floor), #3 (extracted
  `PendingRetest.from_break`, shared by watcher + replay), #4 (watcher invalidation/expiry retire
  tests). Deferred #2 (retest lacks the `is_broken` crash-dedupe backstop a break has), #5 (retest
  alert shows "Volume 0.00× avg"), #6 (pendings don't expire on an ATR-invalid bar), #7 (no Pine parity
  until R3). 5 tests added across the session's retest work; full suite **344 passed, 3 skipped**.

### Session 11 — 2026-10-06 (Claude Code on the web)
**In one line:** the GCP watchlist feature went live on the VM, then a run of small dashboard
polish + a Gemini fallback-model default, each shipped as its own squash-merged PR.

- **Watchlist feature verified live on the VM.** The session-10 code is running on the e2-micro
  with `web.write_token` set (a 32-hex string typed into `config.yaml` on the VM, reads stay
  public). The dashboard shows all 9 symbols TradingView-style; add/remove and one-shot price
  alerts to Telegram are wired. **Docker lesson re-learned the hard way:** the image `COPY src/`
  **bakes the code in**, so a `git pull` alone shows the *old* UI — every code change needs
  `docker compose up -d --build` (watch for a non-`CACHED [7/7] COPY src/` line and
  `Container ... Recreated`), then a hard refresh. A `git pull` run *before* the PR was merged
  also fetched stale `main` once — pull *after* the merge.
- **Dashboard polish, merged in order:**
  - **PR #2** (`config.watchlist_poll_seconds` 15→**5s**; price-axis **precision per symbol**
    via `precisionFor()` — BTC 2dp, SOL/XRP 4dp, PUMP 6dp, applied through
    `candles.applyOptions({priceFormat:{precision,minMove}})`; **favicon + tab logo** as an inline
    base64-SVG breakout arrow beside the `<h1>`).
  - **PR #3** (`0b510a0`) — **chart auto-refreshes every 30s**: `loadChart(fit=true)` gained a
    `fit` arg so the periodic `loadChart(false)` reload preserves zoom/pan and skips the status
    blink; `setInterval(..., 30000)`.
  - **PR #4** (`5ae7671`) — **Gemini fallback model default**: `config.example.yaml`
    `ai.fallback_model: gemini-3.5-flash-lite` (was empty). No code change — the coach already
    retries once with `cfg.fallback_model` on a Gemini 429 (`coach._call_with_fallback`,
    Gemini-only, 429-only, one retry). Set live on the VM too (`config.yaml` is mounted `:ro`,
    so a `docker compose restart` picks it up — no `--build` for a config-only change).
- **Branch workflow (confirmed working):** after each squash-merge, restart the dev branch from
  `origin/main` (`git checkout -B <branch> origin/main`) before the next commit, then
  force-with-lease (the branch then holds only already-merged history, so the force is safe).
  This is what kept PRs #2–#4 `mergeable_state: clean` instead of the `dirty` that bit PR #3's
  first attempt in session 10.
- **Still owed (unchanged from session 10):** the Telegram bot_token that leaked in screenshots
  should be `/revoke`d at @BotFather and swapped on the VM — **not yet confirmed done.** A live
  price-alert fire to Telegram hasn't been exercised end-to-end yet.

### Session 10 — 2026-10-04 (Claude Code on the web)
**In one line:** deployed to a free-tier GCP e2-micro end-to-end (9 OKX watchers + Gemini
coach + public read-only dashboard), then built a **live watchlist + one-shot price alerts**
feature for the dashboard.

- **GCP deploy done (live):** e2-micro in `us-central1` (free tier), `docker compose` stack
  running. **OKX is reachable from GCP** (`subscribed candle1D ...`) where it was 403/DNS-blocked
  on the user's home ISPs — so `exchange: okx` works there. Gemini coach live (`AI coach:
  gemini-3.6-flash`). Dashboard exposed on `:8787` via a `0.0.0.0/0` firewall rule, **read-only**
  (write_token empty at deploy time). Watches extended from SOL to **9 symbols** (SOL, BTC, ETH,
  XRP, SUI, NEAR, ZRO, ASTER, PUMP; ROSE dropped — not an OKX swap). RAM ~90 MiB/970 (+2 GB swap).
- **New feature — watchlist + price alerts** (this session's code; not yet verified live):
  - `journal/pricefeed.py` — `PriceFeed` background task polls OKX `/market/tickers` every
    `web.watchlist_poll_seconds` (default 15s, one call for all symbols), caches last price +
    24h change, and fires **one-shot** price alerts to the notifiers when a target is reached.
    OKX-priced regardless of `cfg.exchange` (symbols are OKX instIds).
  - `db.py` — new `watchlist` + `price_alerts` tables (added to `_SCHEMA`, created via
    IF NOT EXISTS on existing DBs too — no migration/version bump needed) + CRUD methods.
  - `web.py` — `GET /api/watchlist` (symbols + cached prices + alerts, read, no auth) and
    token-protected `POST /api/watchlist` (add/remove) + `POST /api/alerts` (add/remove/toggle).
    `build_app`/`serve` gained an optional `feed` arg (default None — old callers/tests unaffected).
  - `dashboard.html` — Watchlist panel (TradingView-style: symbol · price · 24h%, click to load
    chart, add/remove) + Price-alerts panel (add form, armed/fired status, arm/disable/delete),
    refreshing every 15s. Writes reuse the existing `write_token` localStorage flow.
  - `__main__.py` — starts `PriceFeed` when `web.enabled`, seeds the watchlist from `cfg.watches`
    on first run, passes the feed to the web server.
  - `config.py` — `WebCfg.watchlist_poll_seconds` (default 15 then; lowered to 5 in session 11).
  - Tests: `tests/test_watchlist.py` (7) — DB CRUD + one-shot fire/no-refire/direction. Suite
    **292 passed** (`-m "not live"`; the one live Binance test needs network; `test_coach.py`
    needs the `ai` extra).
- **To use the new feature on the VM:** it needs **writes on** — set `web.write_token` to a long
  random string in `config.yaml` (reads stay public; writes need the token typed into the page
  once). Then `git pull && AI_ENABLED=1 docker compose up -d --build`.
- **Security debt flagged to user:** the Telegram bot_token appeared in screenshots → should be
  `/revoke`d. Dashboard writes on a `0.0.0.0/0` port rely on the write_token alone.

### Session 9 — 2026-10-01 (Claude Code on the web)
**In one line:** no code changes — added `DEPLOY_GCP.md`, a free-tier GCP e2-micro deploy
guide, via PR #1 (squash-merged to `main` as `090b5cf`).

- **Context:** user has a ฿329/mo Google Cloud "Gen AI & Cloud" credit and asked whether to
  deploy on GCP. The recommendation: the watcher is an always-on process (live WS + SQLite on
  a persistent disk), so a small always-on VM is the right shape — **not Cloud Run / serverless**
  (scales to zero, ephemeral FS fights the SQLite volume). Chose the **free-tier e2-micro**.
- **`DEPLOY_GCP.md`** covers: the three free regions (`us-west1`/`us-central1`/`us-east1`), a
  pre-build **2 GB swapfile** for the 1 GB RAM constraint (numpy+pandas+matplotlib is borderline),
  outbound-only (no ingress firewall needed by default), the piwheels-on-x86 no-op note, Docker
  install, secrets via `config.yaml` + `.env`, a verify step (a closed candle, not just a connect
  log — the session-8 lesson), and a one-command bump to e2-small if 1 GB OOMs. Also flags that
  OKX **may** be reachable from a GCP VM (Google egress) where it wasn't on the home ISPs.
- **Credit guidance:** the credit's highest-value use is the **Gemini coach API calls** (the
  "Gen AI" part); e2-micro hosting is ~free on its own.
- **Verified:** core + journal test suite still **300 passed** locally (the 16 `test_coach.py`
  failures seen were only the missing `ai` extra — anthropic/google-genai/mcp not installed in
  this web container — not real defects). The merged file was confirmed present on `main`.
- **Caveat:** the gcloud/apt command sequences are the standard Debian 12 + Docker path and were
  **not** run against a live GCP project. See Next steps #3.
- **Workflow note:** this ran in a Claude Code *web* session on branch
  `claude/compassionate-wozniak-zcnpzq`. GitHub push 403'd until the user re-linked the Claude
  GitHub App mid-session; after that the push, PR, merge, and watch all went through.

### Session 8 — 2026-09-24 (G: clone)
**In one line:** pulled session 7's work (no divergence), closed the WS-silence hole, built and
then code-reviewed the M6 backtest, verified the last two AI paths on Gemini, and dropped the
4H watch on the evidence. 267 → **317 tests**. Everything below is pushed.

- **Remaining five review findings fixed** (2026-09-24). (a) **Gap pricing**: a stop now fills at the worse of the stop and the bar's open (a stop-market order slips), a target at the limit (a limit order does not improve). Measured afterwards: **0 of 43 stop exits gapped through on crypto 1D** — 24/7 markets barely gap, so the numbers did not move. It will matter for the tokenised-equity perps (RKLB and friends), which gap around the underlying's hours. (b) **`-c/--config`**: the report can now use your tuned params, and the header always states which engine produced the signals (`strict defaults` or the config path), so it can never look like it describes a system you are not running. (c) **`closed_ts`** is now entry + `bars_held × bar_seconds(tf)` instead of the entry time, so `analytics.closed()` sequences the equity curve by when trades actually closed — this moved the max-DD column (SOL 1D 10.00 → 8.00, pooled 44.91 → 46.38). (d) Rows whose R is `None` are excluded rather than counted as judged while analytics drops them. (e) **The two "does not time out" WS tests were vacuous** — everything arrived instantly, so they could not tell a per-message deadline from one measured since connect. `FakeWS` now takes a `gap`, and the tests deliver four messages 0.1 s apart under a 0.25 s deadline. Verified by mutation: reintroducing the cumulative-deadline bug now fails the test, where before it passed.
- **Code review of the session's own work, three findings fixed** (2026-09-24). (a) **`--limit` is a bar count, so the first M6 report compared 3 years of 1D against 6 months of 4H and pooled them** — the headline comparison was confounded with the period. Added `--days`, which converts to bars per timeframe so every row shares a window; each row now prints its own window, and rows whose sampled periods overlap by <90% are flagged and the pooled row reads "mixed". Comparability is judged on the *sampleable* range (after warm-up, before the horizon), not the raw candle range (whose padding is a fixed bar count, so 90 days on 1D but 15 on 4H) and not the span of the signals (two markets can share a window and fire months apart) — both of those cried wolf on correct runs. **Re-run fairly, the conclusion got stronger, not weaker**: 1D PF 1.65–2.27 vs 4H PF 0.96–1.21, on 189–233 signals per 4H market instead of ~50. (b) A single unavailable symbol raised out of the fetch loop and lost every market already replayed; each market is now isolated and the skipped ones are named. (c) Signals fired too close to the end of the data were scored at their interim close — near-0R by construction — which is right-censoring; they are now excluded and counted separately, and a signal that *resolved* early is still kept. 18 tests in `tests/test_backtest_report.py`.
- **4H watch dropped** (2026-09-24) on the strength of the M6 numbers, in the local `config.yaml` (4H commented out with the reason, not deleted) **and in `config.example.yaml`, which now ships 1D only** — the multi-watch format is shown as a comment instead, so a fresh install no longer watches 4H by default. "Locked decisions" updated to match. Dropping a watch only stops alerts; the dashboard still charts any timeframe, 4H trades can still be journaled by hand, and the 4H signals already stored are untouched.
- **`/review` and the weekly narrative verified live on Gemini** (scratch copy of the journal, one trade closed in it). `/review` produced correct FACTS/METRICS/RULE VIOLATIONS/OBSERVATIONS/QUESTIONS and spotted that the initial stop sat 0.001 from the liquidation price — and `parity_check` correctly flagged that 0.001 as a number no tool returned (the model subtracted it). Two output defects found and fixed in `prompts.py`: Gemini emitted **LaTeX** (`$n = 1$`) and full float precision (`0.8920327624720762 R`); all three prompts now say plain text only, and that quoting a long decimal to 2 dp is presentation rather than calculation. Re-ran: clean.
- **Bug: `parity_check` crashed on a non-finite metric.** `round(inf)` / `int(inf)` raise, and `profit_factor` is `inf` whenever a period has no losses — so the weekly narrative blew up with `OverflowError` exactly when a trader was having a good week, and it would have taken the *scheduled* Monday report down with it. `_numbers_in_results` and `_norm` now skip non-finite values (there is no digit spelling a reply could quote anyway). This is the same `inf` family as the `/api/summary` JSON bug and the PF-sign bug — **when touching metrics, always test the no-losses case.**
- User asked to reconcile "two versions". There were none: the G: clone was **7 behind, 0 ahead**, working tree clean, so `git pull --ff-only` fast-forwarded to `d10fbf3` with nothing to merge. Its local `config.yaml` already carried both sides (`exchange: binance` from session 6, `ai.provider: gemini` since). 285 tests pass on the merged state.
- **Measured the `/ws` vs `/market/ws` question, settling it**: on `wss://fstream.binance.com`, `/market/ws/solusdt@kline_1m` gave 27 messages and a real closed candle in 29 s; the legacy `/ws/solusdt@kline_1m` gave **0 messages in 84 s with no error at all**. Session 7's fix (`e2f48ac`) is correct. Session 6's "Binance WS verified live" was wrong — it only ever saw the `subscribed` log line, which proves a socket opened, not that anything arrives. **A stream is only verified when a message has been received; a connection log is not evidence.**
- Checked the configured Gemini model against the key: `client.models.list()` returns 44 usable models and `gemini-3.5-flash` is among them, so the local config is valid (3.6/3.7/3.8 flash also exist). `ai.fallback_model` is still empty — worth setting to a lite model now that `d10fbf3` retries a 429 with it, since session 7 hit free-tier 429s.

### Session 7 — 2026-09-23
- Fresh clone on a new machine (`D:\etc\Program\7Days\Trading_Journal`). `git clone` (the folder
  was empty, not a prior `git init`), verified `main` clean and matches origin.
- **Live-checked the repo state against both handoff files and found them stale by one commit**:
  `24aa7a5` ("Gemini AI coach + dashboard enhancements") had already shipped Gemini support
  (`ai.provider: auto | gemini | anthropic`) and dashboard notes/symbol-autocomplete, but both
  handoffs still listed Gemini as a future swap the user would do themselves. Corrected here.
- **Ran the app for real**: installed missing deps (`pandas`, `mplfinance`, `matplotlib` — not
  in the environment despite being in `requirements.txt`), copied `config.example.yaml` →
  `config.yaml` (gitignored). OKX returned HTTP 403 from this machine too (a second, different
  ISP now blocked/rejected after the session-6 DNS block) — set `exchange: binance` again.
  Dashboard came up clean at `127.0.0.1:8787`, watchers backfilled, WS subscribed, chart
  rendered candles.
- **Wired up the Telegram bot live** with a real BotFather token (`@Treading_Jornal_bot`).
  Chat id wasn't known upfront — found it by asking the user to message the bot, then polling
  `getUpdates` directly. Hit a real-world gotcha worth remembering: the user's first `/start`
  sat at a single checkmark (sent-from-device, not yet ack'd by Telegram's server) for several
  minutes — `getUpdates` correctly showed nothing until the message actually reached the server
  and flipped to a double checkmark. Set `channels.telegram.{enabled,bot_token,chat_id}` and
  `telegram_bot.{enabled,allowed_chat_ids}`, restarted the service, confirmed `/help` round-trips
  for real (`/stats` was suggested but never sent — an earlier version of this entry wrongly
  claimed it). Token/chat id live only in the local gitignored `config.yaml`,
  never in this file or in git.
- **Ran the full test suite** (`pytest tests/ -q`): 7 failures, all in `test_coach.py`, all
  from `anthropic` not being installed on this machine (only `google-genai` was). Installed it
  to get a clean baseline (267 passed, 3 skipped) — but the real find was that
  `requirements-ai.txt` and `pyproject.toml`'s `[ai]` extra only ever listed `anthropic` + `mcp`,
  never `google-genai`, even though the coach has supported `ai.provider: gemini` since
  `24aa7a5`. Fixed both files, committed as `b277c8e`.
- **AI coach `/ask` verified live with a real Gemini key** — see the Status section above for
  detail. The user pasted their own `GEMINI_API_KEY` directly into `config.yaml` (I never
  touched the raw key). One diagnostic misstep worth remembering: typing the key literally into
  a `python -c "..."` command to probe the API directly got blocked by the credential-leakage
  guard — redid it as a script that reads the key from `config.yaml` at runtime instead, which
  worked and is the pattern to use next time.
- **`/code-review` of this session's commits → 10 findings, all fixed**:
  - `google-genai` (needs `websockets>=13`) had made `pip install -e .[ai]` **unresolvable**
    against the old `websockets>=12,<13` pin (confirmed: pip ResolutionImpossible across every
    google-genai release). Raised the pin to `websockets>=13,<17` in both manifests — which also
    stops the AI Docker image silently getting a different websockets major than the plain one.
    Clean `pip install -e ".[ai,dev]"` now resolves (websockets 16.1.1, google-genai 2.25).
  - AI extra bounds now in lockstep across `pyproject.toml` / `requirements-ai.txt`:
    `anthropic>=1.0,<2`, `google-genai>=2.12,<3` (floor = the version actually run), `mcp>=1.2,<2`.
  - `docker-compose.yml` now passes `GEMINI_API_KEY` through (only `ANTHROPIC_API_KEY` was).
  - Gemini `/ask` now honours `ai.max_tool_calls` via
    `automatic_function_calling.maximum_remote_calls` (it was only enforced on the Anthropic path).
    Unit-tested and accepted by `GenerateContentConfig` on google-genai 2.25; three live re-runs
    all hit 429 (free-tier quota spent), so the capped call is not yet re-verified live.
  - "AI coach is off" (bot) and CLI help no longer name only `ANTHROPIC_API_KEY`;
    `config.example.yaml`'s `ai:` block documents `provider` and the Gemini model.
  - 11 new Gemini tests in `tests/test_coach.py` (fake `genai` client that runs the tools the way
    automatic function calling does): provider resolution matrix, tool-surface parity with the
    Anthropic wrappers, `/ask` shape + storage + call cap, parity guard + budget, `/review`
    schema/storage/bad-JSON, narrative. 278 pass.
  - Handoffs no longer claim `/stats` was verified — it was never sent.
- **Found while verifying the websockets bump: the Binance kline stream was dead.** The
  `/ws/<stream>` path connects, logs "subscribed", then delivers nothing — on websockets 15 and 16
  alike — so on `exchange: binance` no live candle (and therefore no breakout alert) would ever
  have arrived, with no warning. `/market/ws/<stream>` delivers; switched `binance_ws.py` to it and
  confirmed a real closed 1m SOL candle through `stream_closed_candles`. Worth considering next: an
  idle timeout on `ws.recv()` in both WS providers, so a silent stream reconnects and logs instead
  of waiting forever — that is what hid this.
- Discord webhook, `/review`, report narrative, and the Anthropic coach path remain unverified
  (no webhook/Anthropic key exercised this session) — see Next steps.

### Session 6 — 2026-09-22
- **Local test run of the whole service** (`config.yaml` written for local use — gitignored, alerts + AI off, dashboard on `127.0.0.1:8787`). Service starts, dashboard renders every panel from the DB (equity canvas actually painted, no overflow, no JS errors), CLI round-trip `add → event → close → show → stats → export → backup → footer → memories → report` all good, `backup` self-verified `integrity=ok`, keyless `ask` prints the friendly one-liner. `/api/chart` 502s and the watchers loop their backfill retry — OKX is DNS-blocked here, both handled as designed. All journal writes went to a scratch copy of the DB.
- **Bug found by that run and fixed: "Never widen the stop" was direction-blind.** It keyed on `has_event_sl_moved`, so trailing a stop to break-even counted as widening, and (at 3+ "violations") the coach would have derived a memory asserting the trader keeps widening stops. New fact `rules.sl_widened(direction, events)` walks the `sl_moved` events in order, compares `from`/`to` against the direction (LONG widens down, SHORT widens up), chains a later `to`-only move off the previous one, and returns `None` (rule not applicable) when the numbers or the direction are missing. `has_event_sl_moved` kept for user rules. **Schema v3** (`_migrate_v3`) repoints the stored seed rule and deletes only the violations that are no longer violations, leaving a user-edited condition alone; ran on the real `data/journal.db` (backed up first). 29 new tests (235 pass, 3 live skipped). Two older tests pinned schema facts that a second migration changed (a hardcoded `schema_version` row count, `== 2`) — both now assert against `SCHEMA_VERSION`.
- **Second local run** (repeat with the fix in, plus the webhook this time): the previously-flagged `sl_moved from=77.29 to=82` on a LONG is now silent and widening still flags; full CLI round-trip incl. `--signal 10` linking, `partial_close`, `skip`, `export md`; `/pine/<secret>` stored a Pine alert (`SOLUSDT.P`→`SOL-USDT-SWAP`, `240`→`4H`, close→open time), was idempotent on resend, 403 on a bad secret, and the dashboard showed the new `pine` signal on reload.
- **Second bug fixed: the webhook returned 200 when it stored nothing.** A body that isn't the indicator's JSON (default TradingView message, plain text) parsed to zero objects, so the `rejected` list was empty and the old `200 if stored or not rejected` gave a green tick in TradingView's alert log while nothing reached the journal. Now any request that stores nothing is a `400` carrying an `error` that names what the body should be, and the server logs the first 120 bytes it got. Stored/duplicate requests are unchanged at 200. Verified live with curl (plain text, JSON missing fields, real alert).
- **Third local run — end-to-end with a populated journal** (11 seeded trades on a scratch DB). Both fixes verified in situ: exactly 3 widening violations recorded from 5 `sl_moved` events (the 2 trailing ones excluded), and the derived rule memory cites only those three (`#1, #2, #3`). Memory derivation produced all 5 pattern memories + 2 rule memories with correct n/win-rate; the dashboard rendered them, PF 2.50 and an 11-point equity curve; `/api/summary` is strict JSON. Also drove the **MCP server over stdio** (29 tools): `journal_stats`, `journal_tag_stats`, `journal_memories`, `journal_rule_check` (a proposed FOMO trade breaks only "No FOMO entries"; "Never widen the stop" passes), `journal_similar_trades`, `journal_get_trade` — trade #1 (widened) carries the violation, #4 (trailed) does not, which is what the coach would see. Mobile check at 375 px: no page overflow; wide tables scroll inside `div.scroll`. Note for future driving of the MCP surface: `journal_rule_check` takes a `proposed` dict but `journal_similar_trades` takes flat args with `k` (not `limit`) — extras are silently ignored.
- Added `tests/test_dashboard_lines.py` (9 tests) for the trendline segments the dashboard draws — see the J6 entry below.
- User decision: **they will move the coach to the Gemini API themselves.** Don't build Anthropic-side work unasked; the seams are listed in Next steps #0.
- **Binance as a second data provider** (2026-09-23) — the user's ISP DNS-blocks `www.okx.com`, so the chart had never once rendered here. `data/binance_rest.py` + `data/binance_ws.py` (USDⓈ-M futures) implement the same two functions as the OKX pair, and `data.provider(exchange)` dispatches; `config.exchange` (which existed and was unused) now picks. Call sites updated: watcher, `tools.market_snapshot`, `web.api_chart`, `replay --exchange`. **Symbols stay canonical OKX-style instIds everywhere** — config, journal, Pine — and each provider translates at its own edge (`SOL-USDT-SWAP`→`SOLUSDT`, `4H`→`4h`), so switching never rewrites stored data. Binance has no `confirm` flag, so the forming bar is dropped by comparing `closeTime` against the clock. 23 tests + 1 live. **Verified live from this machine**: both watchers backfilled 500 candles, both WS streams subscribed, and the dashboard chart finally drew — 300 candles, SOL 118.88, RSI 69.9, 5 engine trendlines, alert markers in place. Caveat worth keeping in mind: the two exchanges are different markets, so signals differ slightly; keep `exchange: okx` if parity with the TradingView Pine on `OKX:SOLUSDT.P` matters. Each stored signal records its exchange.
- **Dashboard can write now** (2026-09-23). The user opened the page and found nothing to click — J6 shipped it read-only, every route a GET. Added `POST /api/do {"cmd": "..."}`: the CLI's one-line syntax (`add` / `close` / `skip` / `event` / `sl` / `tag` / `note` / `help`) routed through `Tools`, so rule checks, auto-link and ctx copy behave as everywhere else, and `rule_violations` come back to the page. `sl <id> <price>` deliberately logs an `sl_moved` event (chaining `from` off the previous move) instead of touching `sl_price`, which is what keeps R measured against initial risk. Guarded by `web.write_token` (`X-Journal-Token`, `hmac.compare_digest`): unset → the route is not registered at all and the page hides its command bar, so the default install is unchanged. Per-open-trade buttons prefill the box rather than acting. 5 tests in `tests/test_dashboard_write.py`; driven for real in the browser (add → sl → close, stats updating live, 403 on a bad token). Caught while looking: `map(tradeRow)` passes the array index as the second argument, so every row after the first grew action buttons — always `map(t => tradeRow(t))`.
- The dashboard HTML is served with Cache-Control: no-cache (found on a later run: the browser kept showing the pre-update page until a cache-busting query string was added — after a deploy you would see the old UI and assume nothing changed). FileResponse still sends Last-Modified/ETag, so an unchanged page is a 304.
- **WAL gotcha for scratch copies:** `data/journal.db` runs in WAL mode, so `Copy-Item journal.db` alone gives a stale file (it showed 0 trades). Use `journal backup --dir <scratch>` — it does a proper online snapshot and checkpoints to a single file.
- **First real trades in `data/journal.db`** (2026-09-23): the user's 4 open exchange positions, logged from app screenshots — symbol, direction, entry, leverage, initial stop and the USDT risk they stated. No `position_size` (the screens give USDT notional, and `analytics.pnl_amount` multiplies size by the price move, so a notional there would be wrong); notional/margin/liq. price sit in each trade's `notes`. `journal.account_size` is set to their equity, so `risk_pct` is derived — all four breach "Max risk 1%" (5–15%), which produced the journal's first real memory. The DB is gitignored; `pic/` (exchange screenshots) is now gitignored too — **the repo is public**, so screenshots and journal data must never be committed.
- **Three bugs found while logging those positions** (all fixed, tests added, 239 pass):
  1. **R inverted when the stop sits beyond entry.** The user trailed two stops past break-even. `r_multiple` only guarded `risk == 0`, so negative risk flipped the sign: a winning ZRO exit came out as **−30.6R → LOSS** (SUI −129R). Now `risk <= 0` → `None`, and the convention is explicit everywhere: **`sl_price` is the initial stop, trailing moves are `sl_moved` events**. `planned_rr` inherits the guard.
  2. **`risk_pct` never derived on update.** `add_trade` fills it from `account_size`; `db.update_trade` did not, so a risk stated after the fact stayed percent-less and the max-risk rule was permanently not-applicable. Now both paths behave the same (explicit `risk_pct` still wins).
  3. **`Tools.update_trade` was the only write path not re-running `rules.check`.** Edits never updated `rule_violations` — stale ones survived, new breaches were never recorded. Now it checks and records like `add_trade`/`close_trade`/`add_event`. See the rule in `CLAUDE.md`.
- Note: the CLI has **no `update` command** — `update_trade` exists only on the Tools/MCP surface. Worth adding if editing from the shell comes up again.
- **Repo moved to https://github.com/embrizo/Trading_Journal** (2026-09-22), matching the folder name. Done with `git remote set-url origin` + `git push -u origin main`, so all 27 commits came across — *not* with GitHub's "create a new repository on the command line" snippet the user pasted, which would have appended a stray line to the README, added a "first commit" on top of the real history, and then failed on `git remote add origin`. Verified the new remote's `main` matched local and that the old repo held no extra branches or tags before touching it. `embrizo/Break_Signal` is **archived**, not deleted (the user asked for delete, then chose archive; deleting a repo is theirs to run, not mine). README retitled `# Trading Journal` with a lead paragraph that names Break Signal as the engine — the package, the Pine script and `IMPLEMENTATION_PLAN.md` keep the old name.

### Session 5 — 2026-09-20
- User supplied `trading_journal_implementation_plan_AI_extended.md` (journal + AI copilot concept, Next.js/Supabase/LangGraph stack — file not kept in repo) and asked to integrate it with Break Signal plus an "AI suggestion" feature: log trades with win/loss + reason, then ask Claude in chat for price-action suggestions grounded in that history.
- Wrote `JOURNAL_AI_IMPLEMENTATION_PLAN.md`. Key decisions: keep Python/SQLite/Pi stack (drop Next.js, Supabase, LangGraph, pgvector); separate `data/journal.db`; one shared `journal/tools.py` exposed three ways — MCP server for Claude Code (the "talk in this chat" path, phase J1), Telegram `/ask` via Anthropic SDK tool runner (`claude-opus-5`, read-only tools), and CLI. Deterministic `analytics.py` is the only source of numbers; LLM interprets only. Every watcher alert becomes a `signals` row that trades can link to.
- **Repo relocated** to `G:\7Days\Trading_Journal`. The working copy there had been a partial copy at `a7ac237` (4 commits behind origin); copied `.git` + missing files over, fast-forwarded to `d926166` (multi-scale pivots, data layer, Pine fix). 22 tests pass. The old `G:\7Days\Break_Signal` folder is now a stale duplicate — delete it.
- `signals_sol_1d_binance.csv` (10 rows, replay output) committed as the first backtest batch for journal phase J2.
- **Built phase J0** with defaults for the plan's §10 questions (R-multiples primary; bilingual seed tags from the source doc): `journal/{models,db,analytics,parser,cli}.py` + `__main__.py`, `journal:` config block, 59 new tests (81 total, all pass), README section. CLI smoke-tested end to end (add → close → event → list/show/stats/export). Gotcha: in PowerShell pass the trade line as ONE quoted string — bare `--` is stripped and `104,200` is split on the comma before Python sees it.
- **Built phase J1**: `journal/{tools,similar,rules,mcp_server}.py`, `.mcp.json`, `CLAUDE.md`, `pyproject` extra `[ai]`; 40 new tests (121 total). `rules.py` was pulled forward from J4 because `journal_rule_check` needed it; violations are evaluated and stored on every add/close/event. Drove the MCP server over stdio with the `mcp` Python client — all tools round-trip. `market_snapshot` could not be run live: OKX is DNS-blocked on this machine; the pure `snapshot_from_candles()` is tested on the synthetic breakout fixture. Not yet done: the in-chat smoke test (needs a fresh Claude Code session to load `.mcp.json`).
- **Code review of J0–J2** (`/code-review`, 6 findings, all fixed): tag counted twice when used at ENTRY+EXIT; `add_trade` crashed on a tf outside the OKX bar table; CLI bypassed `Tools` (no rule checks / seed / ctx copy); stats classified by R sign and could contradict `search_trades(outcome=)` → now count by `outcome`; PF=∞ became `null` over MCP → now `"inf"`; `rename_tag` clash was a raw IntegrityError. Added `tests/test_cli.py`. 137 tests pass.
- **Built phase J6 (3 of 4)**: vision review (`Coach.review(with_images)`, `kind='vision'` rows), TradingView webhook (`journal/webhook.py`, `/pine/<secret>`, verified with curl), and the dashboard (`journal/web.py` + `static/dashboard.html`, **aiohttp not FastAPI** — one server/port shared with the webhook; Lightweight Charts with engine lines from `snapshot_from_candles` anchors, alert/trade markers; verified in the browser pane — chart itself shows the OKX error here). Found in the browser: `/api/summary` emitted `Infinity` (Python json) which browsers reject → all dashboard payloads go through `tools.json_safe`; test asserts strict JSON. Embeddings intentionally not built (trigger not met). `.claude/launch.json` starts the service for `/run` (expects a `config.yaml`). 206 tests pass.
- **Dashboard line tests** (`tests/test_dashboard_lines.py`, 9 tests): the two-point segment `(anchor_ts, anchor_value) → (last_ts, value)` that `dashboard.html` draws is checked against the fixture line — endpoints on the line, collinear with `slope_per_bar`, interpolation hits the other pivot highs exactly, no high above the segment, anchor is a real candle time, segment extends by one bar on a new candle, mirrored fixture gives the support side, `n < 30` → no `lines` key (page does `snap.lines || []`), and `/api/chart` line times map onto the served candles' `time` (s). 215 tests pass.
- **Built phase J5**: `journal/backup.py` (online `sqlite3` backup → `data/backups/journal-<stamp>.db` forced to `journal_mode=DELETE` so it is one file, `.md` twin, prune to `journal.backup_keep`, `verify()`; daily in-process scheduler at `journal.backup_time`; CLI `journal backup`), `journal/export.py` (md/csv/json shared by CLI and backup), `requirements-ai.txt` + Dockerfile `ARG AI_ENABLED`, compose env passthrough (`ANTHROPIC_API_KEY`, `OKX_REST_URL`, `OKX_WS_URL`) and documented `./data` layout. `docker compose config` validates; ran a real backup of `data/journal.db`. First backup left `-wal/-shm` sidecars (fixed; the two stray files from 11:04 can be deleted). 178 tests pass.
- **Built phase J4**: `journal/memory.py` (deterministic evidence-backed memories: tag/tf/direction/RSI-band patterns with n ≥ 5 and lopsided win rate over 90 d, rules broken ≥ 3×; upsert by key, prune unconfirmed, keep confirmed + trader notes), `journal/report.py` (weekly/monthly metrics block → markdown, optional narrative via `Coach.narrative()`, optional PNG, in-process scheduler wired in `__main__`), footer rule hint, schema **v2** (`memories.key`) via the migrations table — verified on the real `data/journal.db`. Seed rules now only on DB creation. Bot `/report /memories /confirm /forget`; CLI `report`, `memories`; MCP `journal_report`, `journal_memories`, `journal_confirm_memory`, `journal_forget_memory`, `journal_add_memory_note`. Also: watcher backfill retry with backoff (was: service died when OKX unreachable at boot — verified live). Driving the report exposed a PF bug (declared-LOSS-at-+R made PF "inf") → PF sums only sign-matching R. 172 tests pass. matplotlib is NOT installed here, so `chart_png` is untested visually.
- **Built phase J3**: `journal/coach.py` (AsyncAnthropic tool runner, 11 read-only `@beta_async_tool` wrappers, `parity_check()` number guard, `/review` via `messages.parse` + pydantic, every answer stored in `ai_analysis`, daily budget), `journal/prompts.py` (coach_v1 / review_v1 / weekly_v1), `notify/telegram_bot.py` (long-poll command bot, allowlist, `/shot` photos, pure `handle_command`), `build_telegram_bot()` in `__main__`, `telegram_bot:` + `ai:` config, CLI `ask` / `review`. Installed `anthropic 1.7.0` into the hermes venv. 20 unit tests with a fake client + 3 key-gated live evals (marker `live`). 154 pass, 3 skipped. **No API key on this machine** → live evals and a real `/ask` are untested; the SDK request shape (adaptive thinking, cache_control on system, max_iterations) was taken from the claude-api skill docs for SDK 1.x.
- **Built phase J2**: watcher persists every alert to `journal.db` (`Watcher(..., journal=)`, wired in `__main__`), `replay.py --to-journal`, `journal import-signals`, `analytics.signal_history()` + `journal/footer.py` alert footer (`format_message(sig, footer)` keeps `notify` independent of `journal`), MCP tool `journal_signal_history` (24 tools now). Imported `signals_sol_1d_binance.csv` into the real `data/journal.db` (10 backtest signals, ids 1–10, gitignored). 7 new tests (128 total). Watcher test exercises `_on_close` on the synthetic breakout with an in-memory `State` + journal — no network.

### Session 4 — 2026-09-07
- **Added multi-scale pivot detection** (IMPLEMENTATION_PLAN.md §11). A user example (Gold 4h) showed a valid consolidation trendline the single-scale detector missed. Added a finer pivot pass (`use_fine_pivots`, `pivot_len_fine=3`) merged with the coarse scale; the touch-cluster gap shrinks to match. New inputs default ON. Mirrored in Pine (`useFine`/`pivotFine` + `mergeP` + swap-ordered pairing + a `debugCand` toggle that draws all candidates) and Python core (`params.py`, `pivots.merge_pivots`, `engine._pivot_bars`, `trendline` touch_gap).
- Verified: 22 tests pass (2 new — a synthetic line detectable at L=3 but not L=5). Live replay: fine OFF = 12 signals (unchanged), fine ON = 14 (2 extra valid breaks). **Pine not compiled here — load it on TradingView to confirm; use `debugCand` to see candidates.**

### Session 3 — 2026-09-07
- Ran `/handoff` on a fresh machine. **Found the `data/` package was missing** — never on disk, never committed, yet imported by `watcher.py` and `backtest/replay.py`, so both entry points crashed at import. Wrote `ANTIGRAVITY_HANDOFF.md` and rewrote this file.
- **Wrote the `data/` package** (`__init__.py`, `okx_rest.py`, `okx_ws.py`) matching the existing call-site signatures. Verified live: 20 tests pass, REST backfill returns 500 clean SOL 1D candles, `replay.py` produces 12 signals end to end, and the WS stream yielded a confirmed `candle1m` in ~13s. Only the notify layer (needs secrets) remains un-run.
- **Found & fixed the root cause:** `.gitignore` had an unanchored `data/` (meant for the Docker state volume) that also matched `src/break_signal/data/`, silently swallowing the source package in Session 2. Changed to `/data/`. Committed everything as `3590c43` (local, not pushed).

### Session 2 — 2026-09-06
- Built Phase 2 Python service: `core/`, `notify/`, `render/`, `backtest/replay.py`, `watcher.py`, `__main__.py`, Docker files, config example, 20 passing core tests. Rewrote README.
- Documented the `last_bar-1` validity-walk decision and the pivot-timestamp line id.
- (In hindsight: the `data/` layer *was* written this session but was silently gitignored, so it never entered the commit — root-caused and fixed in Session 3.)

### Session 1 — 2026-09-06
- User provided a TradingView SOLUSDT 1D screenshot with hand-drawn trendlines and asked for an auto-trendline breakout alert system.
- Decided: TradingView Pine first (prove rules visually), then Python service on Pi 5 for multi-symbol + Telegram/Discord.
- Wrote `IMPLEMENTATION_PLAN.md` and `pine/break_signal.pine` (complete Pine v6 indicator).
- User locked decisions: OKX futures, 1D+4H, Telegram+Discord, strict quality, Pi 5 hosting.
- `.gitignore` protects `config.yaml`, `.env`, `state.db`. Pushed to GitHub.

## How to resume in a new session

1. Read this file and the Status section at the top.
2. Also read `ANTIGRAVITY_HANDOFF.md` if another tool worked here.
3. Skim recent commits for anything landed after this file was last updated.
4. Pick up at Next steps #0 (journal J0) unless the user says otherwise.
5. Update this file's session log and state before ending the session.
