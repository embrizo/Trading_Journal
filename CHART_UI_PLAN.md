# `/chart` — TradingView-parity UI + new drawing tools (implementation plan)

**Created:** 2026-12-13 (session 15) · **Owner page:** [`web.py`](src/break_signal/journal/web.py) `/chart`
**Baseline:** sessions 13–15 shipped the page; 14 drawing kinds + measure, 3 panes, EMA/BB/MACD,
watchlist, S/R table, magnet/log/hide/fit/PNG/fullscreen, deployed live on the GCP VM.

**Goal:** make `/chart` read and behave more like [TradingView's chart](https://www.tradingview.com/chart)
— a **grouped drawing toolbar**, **more drawing tools**, **chart-type switching**, and the small
UX touches (keep-drawing, undo, object list, settings) that make it feel native — **without**
breaking the project's rules: no build step, vanilla ES modules, Lightweight Charts 5.3.0, and
**every number computed in Python** (`core/indicators.py` / `analytics.py`), never in JS.

> This is a roadmap, not a locked spec. Phases are ordered by **ROI (how much more "like TV" it
> feels) ÷ effort**. Do them in order; each phase ships on its own and leaves the page working.
> Pick a phase, then write a task-by-task plan for it (the session-13 plan under
> `docs/superpowers/plans/` is the format) before touching code.

---

## Where TradingView is ahead of us today (gap analysis)

Grounded in the live TV chart (2026-12-13). The **`/chart` today** column is what we already have; the **Gap** column is what's missing.

| Area | TradingView | `/chart` today | Gap |
|---|---|---|---|
| Drawing rail | ~10 **grouped** category buttons, each a flyout of many tools; favorites bar | flat scrolling rail of 15 tools | **grouping + flyouts** |
| Drawing count | ~90 tools | 14 kinds + measure | **~25 high-value ones** |
| Keep tool armed | "Stay in drawing mode" toggle | tool resets to cursor after each draw | **keep-drawing** |
| Undo / redo | full stack | none | **undo/redo** |
| Object tree | list of all drawings, select/hide/delete | none | **object list panel** |
| Lock / remove-all | lock drawings, remove all objects | hide only | **lock + clear-all** |
| Per-object edit | right-click menu + settings dialog | color/width picker only | **context menu + settings** |
| Chart type | candles, bars, hollow, line, area, baseline, HA, … | candles only | **type switcher (HA/line/area/bars)** |
| Symbol search | fuzzy modal | `<input>` + datalist | **search modal** |
| Status line | symbol · OHLC coloured · change % · hover settings | OHLC legend + badge | **change % + colour + hover** |
| Settings dialog | appearance / scale / sessions | none | **settings dialog** |
| Scale controls | log · % · auto · invert | log only | **% + auto + invert** |
| Time range tabs | 1D 5D 1M 3M 6M YTD 1Y All | none | **bottom range tabs** |

We will **not** chase 1:1 parity (replay, trading panel, compare-symbols overlays, 90 tools). The
items above are the ones that carry the "feels like TradingView" weight for a single-user journal.

---

## The one pattern every new tool follows (don't re-derive it)

A storable drawing kind touches **four places in lockstep** (this is the rule the v4/v5 migrations
established — see `Claude_HANDOFF.md` "/chart conventions"):

1. **`static/chart/primitives/<kind>.js`** — subclass `DrawingPrimitive` (`primitives/base.js`),
   set `static get POINTS`, override `render(scope, px)` and, when the anchor-chain geometry is
   wrong for the shape, `segments()` / `handles()`. Anchors are `{ts, price}` (ts in **ms**);
   `base.js` owns the ms↔s and pixel projection, incl. `rayToEdge()` for rays and
   `pointToPixels`/`pixelsToPoint` past the last bar. **No arithmetic that belongs in Python.**
2. **`static/chart/drawings.js`** `KINDS` — register `kind: Class`. The store, pointer state
   machine (`main.js attachDrawTools`), persistence and read-only gating then need **no change**;
   `attachDrawTools` already places by arity (`store.anchors(kind)`).
3. **`static/chart/chart.html` + `toolbar.js`** — add the rail button (`data-tool="<kind>"`); in the
   grouped rail (Phase A) it goes inside its category flyout.
4. **DB + API** — bump `SCHEMA_VERSION`, add `_migrate_vN` that rebuilds `drawings` with the widened
   `kind` CHECK (SQLite can't `ALTER` a CHECK), keep the `_SCHEMA` CREATE block current, and extend
   `web.py` `DRAWING_KINDS`. One migration per batch of new kinds, not per kind.

Anything the shape needs to *compute* (Heikin-Ashi candles, a chart-type transform, pattern ratios
a label shows) is produced in Python — series/transforms in **`core/indicators.py`**, any price/R
metric in **`analytics.py`** (never `tools.py`, per CLAUDE.md) — and shipped on `/api/chart`.

---

## Phase A — Toolbar & drawing UX (biggest TV-feel, zero new primitives)

This is where the page starts to *feel* like TradingView. All of it is front-end; no DB change.

- **A1 · Grouped drawing rail with flyouts.** Restructure `toolbar.js` + `chart.html` from a flat
  list into ~8 category buttons, each opening a flyout submenu; the active tool's icon shows on the
  category button (TV behaviour). Groups: **Cursor** (cursor, measure), **Trend lines** (trendline,
  ray, extended line, hline, vline, cross line, info line, trend angle), **Fib & Gann** (fib, fibext,
  fibtime, fib channel, pitchfork, gannfan, gannbox), **Patterns** (XABCD, HnS, ABCD, Elliott…),
  **Positions** (long/short position, price/date range), **Shapes** (rect, rotated rect, ellipse,
  triangle, brush, polyline), **Annotations** (text, callout, flag, arrows, price label), **Icons**.
  Keep `attachToolbar`'s single-active-tool contract and `onTool(kind)` callback — only the DOM and
  selection UI change. **Effort: M.** *Do A1 first; every later tool slots into a group instead of
  lengthening a flat rail.*
- **A2 · Favorites bar.** A thin row of star-pinned tools above the chart (localStorage), like TV's.
  **Effort: S.**
- **A3 · Keep-drawing + lock + clear-all.** Three toggles/buttons next to magnet: *keep drawing*
  (don't reset to cursor after a commit — `attachDrawTools.commitDraft` already calls
  `toolbar.set('cursor')`; gate it on the flag), *lock drawings* (ignore pointer selection/drag),
  *remove all objects* (`store.clear()`, already exists — just a button + confirm). **Effort: S.**
- **A4 · Undo / redo.** A bounded command stack in `drawings.js`: each add/move/style/remove pushes
  an inverse. Ctrl+Z / Ctrl+Y and two top-bar buttons. Writes still go through the store's existing
  POST path, so redo of an add re-POSTs. **Effort: M** (the fiddly part is move/style coalescing).
- **A5 · Object tree panel.** A collapsible list (reuse the right column) of the instrument's
  drawings — kind icon + label, click to select/scroll-to, eye to toggle visibility, × to delete.
  Reads `store.all()`; visibility is a new per-drawing `style.hidden`. **Effort: M.**
- **A6 · Right-click context menu + per-object settings.** Right-click a selected drawing →
  Settings / Clone / Bring-to-front / Delete. Settings is a small dialog over the current style
  picker: colour, **line style (solid/dashed/dotted)**, width, opacity, and for text the font size.
  Line style persists in `style` (the DB already stores arbitrary `style` JSON). **Effort: M.**

---

## Phase B — New drawing tools (extend `KINDS`)

Each sub-item is one or a few primitives following the four-place pattern above. Grouped by
difficulty. Batch the DB CHECK migration per sub-phase (one `_migrate_vN` for the whole batch).

- **B1 · Trend-line family (easy, high value).** `extended` (line both ways), `hray` (horizontal
  ray), `crossline` (h+v through a point), `infoline` (trendline + px/%/bars/angle label), `trendangle`
  (trendline + angle label). All are 1–2 anchors reusing `strokeSegment` + `rayToEdge`. **Effort: M.**
- **B2 · Geometric shapes.** `ellipse`/`circle`, `rotatedrect`, `triangle` (3-anchor closed),
  `polyline`/`path` (n-anchor — needs a terminating double-click, a small `attachDrawTools` tweak),
  `brush`/`highlighter` (freehand — pointer-move samples points). **Effort: M–L** (freehand +
  n-anchor are the new mechanics).
- **B3 · Annotations.** `callout` (text + leader line, 2-anchor), `flag`/`signpost`, `arrowmarker`
  + `arrowup`/`arrowdown` (glyphs at a point), `pricelabel` (label pinned to a price), `note`/
  `anchoredtext`. Mostly text/glyph rendering on 1 anchor. **Effort: M.**
- **B4 · Positions & ranges (trader-facing, high value for a journal).** `longpos`/`shortpos`
  (entry + stop + target boxes with R:R and % labels — the numbers come from **Python**, a tiny
  `analytics.py` helper, not JS), `pricerange`, `daterange`, `datepricerange`, `barspattern`. **Effort: L**
  (the R:R / % label maths must live in `analytics.py`, per CLAUDE.md — not `tools.py`).
- **B5 · Fib & Gann extras.** `fibchannel`, `fibspeedfan`, `fibcircle`. Reuse the fib ratio set.
  **Effort: M.**
- **B6 · Patterns (stretch — do last, or skip).** `xabcd`, `headshoulders`, `abcd`, `threedrives`,
  `elliottimpulse`/`elliottcorrection`, `cyclelines`. These are n-anchor with ratio labels (Python)
  and the most code per tool. **Effort: L.** Only if the user actually wants pattern tools.

---

## Phase C — Chart chrome & types (make the frame look like TV)

- **C1 · Chart-type switcher.** A top-bar dropdown: Candles (default), Hollow candles, Bars, Line,
  Area, Baseline, **Heikin-Ashi**. Line/Area/Baseline/Bars are series-swaps in `panes.js`; HA and
  hollow need the transformed series, so **compute HA in `core/indicators.py`** and ship it on
  `/api/chart` (`candles_ha`) — no JS maths. Switching re-creates the price series and re-attaches
  primitives/markers. **Effort: M.**
- **C2 · Symbol search modal.** Replace the `<input>`+datalist with a TV-style modal: fuzzy filter
  over `cfg.watches` + aliases + `db_symbols`, keyboard nav, recent list. **Effort: M.**
- **C3 · Status-line enrichment.** Extend `legend.js`: coloured O/H/L/C, **change vs previous close
  with % and up/down colour**, and reveal chart-type / settings icons on hover over the line, like
  TV. The change number comes from the candles already loaded. **Effort: S.**
- **C4 · Settings dialog.** A tabbed dialog (gear in the top bar): *Symbol* (candle up/down/wick
  colours, body/hollow), *Scales* (log / **percent** / auto / **invert**), *Appearance* (grid,
  background, crosshair), *Timezone/Sessions*. Persist to localStorage; apply via `applyOptions`.
  **Effort: M–L.**
- **C5 · Price-scale controls.** Add **percent** and **auto/invert** next to the existing log toggle
  (bottom-right of the price axis, as TV places them). Small once C4's plumbing exists. **Effort: S.**
- **C6 · Bottom time-range tabs.** `1D 5D 1M 3M 6M YTD 1Y All` under the chart — each sets
  `timeScale().setVisibleRange(...)` from the loaded candles (and later could re-fetch more bars).
  **Effort: S.**

---

## Phase D — Persistence & coach

- **D1 · Richer `style` round-trips.** Line style, opacity, font size, `hidden` all persist in the
  existing `style` JSON (no schema change — the column is already free-form). Confirm the coach's
  read path (`Tools.drawings()` / `journal_drawings`) still returns them verbatim.
- **D2 · Per-(symbol, tf) chart settings** could later persist server-side like `drawings`; for now
  localStorage is enough and keeps the DB clean.

---

## Suggested first slice (if you want one shippable PR)

**Phase A1 + A3 + A4 + B1** — the grouped rail, keep-drawing/lock/clear-all, undo/redo, and the
trend-line family. That single PR is the moment the page stops feeling like "a chart with some
tools" and starts feeling like TradingView, and it needs **one** DB migration (v6, for B1's kinds).

## Constraints & review focus (carry over from the session-13 plan)

- **No build step, no npm, vanilla ES modules.** Lightweight Charts stays pinned to **5.3.0**.
- **No arithmetic in JS.** HA candles and indicator series → `core/indicators.py`; any price/R
  metric (position R:R, % P/L) → `analytics.py` (CLAUDE.md: the only place prices/R are computed) —
  shipped on `/api/chart`. The committed test that asserts `main.js` has no `/1000` guards the ms↔s
  rule; keep that spirit.
- **Reads open, writes need `web.write_token`.** New write paths (if any) use `hmac.compare_digest`
  and the read-only rail degradation must still hold (Phase A buttons disable when writes are off).
- **Drawings bypass `journal/tools.py` for writes** by design; they are page state, not trade
  records. `Tools.drawings()` is the coach's **read** path only.
- **Symbols are canonical OKX instIds**, resolved through `tools._sym()`; the drawings table is keyed
  by the canonical symbol + canonical tf (`config.canon_tf`), so a new tool must not re-introduce a
  raw-vs-canonical key.
- **v5.3.0 traps to respect:** `attachPrimitive` schedules no repaint (`base.js attached()` calls
  `requestUpdate()`); an empty pane can't be collapsed (create/remove, like MACD); don't hide an
  empty pane price scale.
- **Verify in a browser with a negative control**, per house rule — pytest only checks the served
  bytes, not rendering. Local OKX is DNS-blocked → use `exchange: binance` for live checks; the VM
  uses `exchange: okx`.

## Testing posture

- pytest: for each new kind, pin it in `test_drawings_api.py` (handler accepts it) and
  `test_journal_db.py` (DB CHECK accepts it, migration round-trips), and in `test_chart_page.py`
  (the rail/html exposes the button). Mirror the existing tests.
- Browser: draw → reload → confirm it persists and matches; test read-only degradation.
- Full suite `-m "not live"` must stay green (413 passed today).

## Deploy

Same as session 15: push to `origin`, then on the VM (`break-signal`, zone `us-central1-a`,
**project `tradingjornal-510506`**, repo at `/home/g3mbr1z0/Trading_Journal`) run
`git pull --ff-only` + `sudo AI_ENABLED=1 docker compose up -d --build` (detached; ~6 min build).
