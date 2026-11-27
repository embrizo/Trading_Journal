# Task 4 report — `/chart` page shell (static modules, candles, timeframe buttons)

## What I implemented

**`src/break_signal/journal/web.py`** (modified, 3 small additions, nothing reformatted)
- `async def chart_page(_req)` → `FileResponse(STATIC / "chart.html", headers={"Cache-Control": "no-cache"})`,
  registered as `app.router.add_get("/chart", chart_page)` right after `/`.
- `app.router.add_static("/static/", STATIC, show_index=False, follow_symlinks=False)`, registered after
  the GET API routes and before the write routes.

**`src/break_signal/journal/static/chart.html`** (new)
- Pins `https://unpkg.com/lightweight-charts@5.3.0/dist/lightweight-charts.standalone.production.js`.
- Loads the page with `<script type="module" src="/static/chart/main.js"></script>`.
- The dashboard's `:root` custom properties copied verbatim, plus the same favicon and logo mark.
- Layout contract exactly as the brief specifies: `html, body { height:100%; margin:0; overflow:hidden }`,
  a 44 px `#topbar`, a 48 px `#rail` (empty placeholder for Task 7), and
  `#chart { position:absolute; inset:44px 0 0 48px }`.
- Top bar holds: home link to `/`, symbol input + datalist, `#tfs` (buttons rendered by `main.js`),
  `#hdr` (the `<symbol> · <tf> · <EXCHANGE>` line) and `#status`.

**`src/break_signal/journal/static/chart/format.js`** (new) — `priceDecimals(price)`, `fmt(x, d)`, `pctChange(a, b)`.
`priceDecimals` is a line-for-line port of Python `tools.price_decimals`, including the piecewise
`[0.001, 1)` band and the `Number.isFinite` / `price <= 0` guard.

**`src/break_signal/journal/static/chart/api.js`** (new) — `getJSON(url)`, `postJSON(url, body)`, `tokenStore`.
Lifted from the dashboard's `j()` / `postJSON()` / `store`: same `localStorage` key (`journal_token`, so the
token the dashboard already stored works here), same try/catch guards, same `X-Journal-Token` header, same
re-prompt on 403. The one behavioural translation: the dashboard reported errors through its `#cmdout`
element; the module throws `Error` instead (as `getJSON` already did), leaving presentation to the caller.
The dashboard recursed unboundedly on repeated 403s; here it is a single retry, which is what the
interface contract asks for ("re-prompts once on 403").

**`src/break_signal/journal/static/chart/panes.js`** (new) — `buildChart(container) -> {chart, price, panes}`
with `panes = { price: 0 }`. v5 call form only: `chart.addSeries(LC.CandlestickSeries, CANDLE_OPTS, 0)`.
Chart options = the dashboard's dark theme + `crosshair: { mode: LC.CrosshairMode.Normal }` with dashed
vert/horz lines + `timeScale: { timeVisible: true, rightOffset: 8 }`.

*One deliberate deviation from the brief's snippet:* the brief shows a const `CHART_OPTS`. `crosshair.mode`
and the dashed line style read `LC.CrosshairMode` / `LC.LineStyle` off the UMD global, which does not exist
at module-evaluation time, so the options are built by a small `chartOpts(LC)` function called inside
`buildChart`. Same values, same shape; only the binding is lazy. The exported interface (`buildChart`) is
unchanged. Both enums were confirmed present on the 5.3.0 global in the browser (see below).

**`src/break_signal/journal/static/chart/main.js`** (new) — `boot()` and `state`, with `loadChart` on `state`.
- `boot()` builds the chart, reads `/api/config`, fills the symbol datalist (watches + both sides of the
  aliases + journal history, same derivation as the dashboard), wires the timeframe buttons and the symbol
  input, then loads `?symbol=`/`?tf=` from the URL, falling back to the first watch.
- `loadChart(symbol, tf, {fit})` fetches `/api/chart?symbol=&tf=&bars=500`, calls `price.setData(d.candles)`
  with the times **as given** (epoch seconds — there is no `/1000` anywhere on this page), then applies
  `priceFormat: { type:'price', precision:p, minMove:10**-p }` with `p = priceDecimals(lastClose)`.
- `syncUi()` keeps the active timeframe button, the header line, the symbol box and the URL
  (`history.replaceState`) in step, so every chart is linkable and nothing reloads the page. When the server
  resolves an alias (`BTC` → `BTC-USDT-SWAP`) the UI and URL adopt the resolved symbol.
- Failures (e.g. the exchange refusing a symbol) clear the series and show the message in `#status`.

**`tests/test_chart_page.py`** (new) — the brief's file, verbatim.

## TDD evidence

### RED — `python -m pytest tests/test_chart_page.py -q`

```
FFFFF.                                                                   [100%]
...
    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get("/chart")
>           assert r.status == 200
E           AssertionError: assert 404 == 200
E            +  where 404 = <ClientResponse(http://127.0.0.1:50399/chart) [404 Not Found]>...
tests\test_chart_page.py:25: AssertionError
...
>           assert r.status == 200, path
E           AssertionError: /static/chart/api.js
E           assert 404 == 200
E            +  where 404 = <ClientResponse(http://127.0.0.1:50403/static/chart/api.js) [404 Not Found]>...
=========================== short test summary info ===========================
FAILED tests/test_chart_page.py::test_chart_page_served_and_pinned_to_v5 - As...
FAILED tests/test_chart_page.py::test_modules_are_served_as_javascript[/static/chart/api.js]
FAILED tests/test_chart_page.py::test_modules_are_served_as_javascript[/static/chart/format.js]
FAILED tests/test_chart_page.py::test_modules_are_served_as_javascript[/static/chart/panes.js]
FAILED tests/test_chart_page.py::test_modules_are_served_as_javascript[/static/chart/main.js]
5 failed, 1 passed in 1.14s
```

Expected failure, for the expected reason: no `/chart` route and no `/static` route existed, so all five
route-dependent assertions get 404. The sixth test (`test_static_route_does_not_escape_the_static_dir`)
passed vacuously in RED — with no static route at all, `/static/../../config.py` is a plain 404, which is
in its allowed `(403, 404)` set. It becomes meaningful only now that the static route exists.

### GREEN — `python -m pytest tests/test_chart_page.py -q`

```
......                                                                   [100%]
6 passed in 0.63s
```

### Full suite — `python -m pytest tests/ -q -m "not live"`

```
........................................................................ [ 18%]
........................................................................ [ 37%]
........................................................................ [ 56%]
........................................................................ [ 75%]
........................................................................ [ 94%]
....................                                                     [100%]
380 passed, 4 deselected in 8.88s
```

Baseline was 374 passed / 4 deselected; 374 + 6 new = 380. Nothing previously passing fails. Output is
clean — no warnings, no stray prints. (Both suites re-run after the final comment tweak in `panes.js`:
`6 passed`, `380 passed, 4 deselected in 8.73s`.)

### Python ↔ JS parity check for `priceDecimals`

Python (`python -c "...price_decimals..."`), covering the 9 contract rows, the powers of ten either side of
the piecewise band, and the guards:

```
[(0.001, 6), (0.01, 5), (0.1, 4), (1, 4), (10, 3), (100, 2), (1000, 2), (231.5, 2), (45.67, 3), (2.5, 4),
 (0.7109, 4), (0.064, 5), (0.006416, 6), (0.00035468, 8), (3.5468e-06, 10), (1.23e-09, 12),
 (0, 2), (-5, 2), (nan, 2), (inf, 2)]
```

JS, evaluated in the browser against the served `format.js` — identical in every case:

```
231.5 -> 2 (want 2) OK          0.064 -> 5 (want 5) OK          0.0000035468 -> 10 (want 10) OK
45.67 -> 3 (want 3) OK          0.006416 -> 6 (want 6) OK       1.23e-9 -> 12 (want 12) OK
2.5 -> 4 (want 4) OK            0.00035468 -> 8 (want 8) OK
0.7109 -> 4 (want 4) OK
powers: 0.001->6, 0.01->5, 0.1->4, 1->4, 10->3, 100->2, 1000->2
guards: priceDecimals(0|-5|NaN|Infinity|null) === 2 in all five cases
fmt(1.23456,3)="1.235"  fmt(null)="–"  fmt('x')="x"   pctChange(100,103)=3.0000000000000027
```

The floating-point worry (`Math.log10` vs `math.log10` at exact powers of ten) was checked explicitly and
both sides agree on 0.001 / 0.01 / 0.1 / 1 / 10 / 100 / 1000.

## Browser verification

Started with `$env:PYTHONPATH="src"; python -m break_signal -c config.yaml` and opened
`http://127.0.0.1:8787/chart?symbol=SOL-USDT-SWAP&tf=1H` (SOL per the controller's ruling; PEPE is
unreachable on the Binance fallback).

- **Candles fill the viewport.** 500 1H bars (2026-11-05 17:00Z → 2026-11-26 12:00Z, verified via a fetch in
  the console), chart element measured 976 × 724 in a 768 px-tall window — i.e. exactly `100vh − 44px`.
- **Header and controls.** Top bar reads `SOL-USDT-SWAP · 1H · BINANCE` from `cfg.exchange`; the three
  buttons render as `1h` / `4h` / `D` with `1h` marked active.
- **Timeframe buttons switch data without a reload.** Clicking `4h` redrew with 4H bars (Sep → Nov range)
  and the URL became `?symbol=SOL-USDT-SWAP&tf=4H`; clicking `D` redrew daily bars and the URL became
  `tf=1D`. Both kept the same document (`history.replaceState`, no navigation).
- **Price precision.** SOL 1H axis showed 3 decimals (`70.940`) — `priceDecimals(70.94) = 3`. BTC showed 2
  (`60429.90`). `priceDecimals(0.0000035468)` evaluated in the console returned **`10`**, as required.
- **Symbol box + alias resolution.** Typing `BTC` and pressing Enter loaded `BTC-USDT-SWAP`; the input,
  header line and URL all adopted the server-resolved symbol.
- **Error path.** `?symbol=PEPE-USDT-SWAP` (the known Binance 400) rendered the empty chart and the red
  status `chart unavailable: BINANCE fetch failed: BinanceError: ... HTTP 400: {"code":-1121,"msg":"Invalid
  symbol."}` instead of a broken page.
- **The dashboard is untouched.** `/` loaded and rendered normally (still on the v4 CDN; this task did not
  modify it).
- **Console clean.** `read_console_messages` returned "No console logs" for every SOL/BTC load. The only
  entry in the whole session was one `Failed to load resource: 502 (Bad Gateway)` — the server's own 502 for
  the deliberate PEPE attempt, which the page handles and displays. No JS errors, no warnings.
- **v5 global confirmed on the pinned bundle** (`Object.keys(window.LightweightCharts)`): `CandlestickSeries`,
  `HistogramSeries`, `LineSeries`, `createSeriesMarkers`, `createChart`, plus `CrosshairMode` and `LineStyle`
  — so `panes.js`'s crosshair options are safe.
- Server log showed only the known harmless `ClientConnectorDNSError: Cannot connect to host www.okx.com`
  from the watchlist price feed. Server stopped afterwards.

## Files changed

- `src/break_signal/journal/web.py` (modified: +12 lines, no other lines touched)
- `src/break_signal/journal/static/chart.html` (new)
- `src/break_signal/journal/static/chart/api.js` (new)
- `src/break_signal/journal/static/chart/format.js` (new)
- `src/break_signal/journal/static/chart/panes.js` (new)
- `src/break_signal/journal/static/chart/main.js` (new)
- `tests/test_chart_page.py` (new)

## Self-review findings

- **Fixed during review:** `panes.js`'s header comment originally spelled out the three v4 method names
  (`addCandlestickSeries` / `addLineSeries` / `addHistogramSeries`) while explaining that they are gone.
  Harmless today (the test only scans the HTML page), but a later grep-style guard across the module
  directory would trip on it, so the comment was reworded to describe the removal without the literal
  identifiers. Both suites re-run after the change.
- Checked: no `/1000` or any other division of a candle time anywhere in the page or modules.
- Checked: `git diff` on `web.py` is three insertions; no neighbouring line was reformatted.
- Checked: `git status` shows only the four intended paths — `config.yaml` is gitignored and is not staged.
- Checked: the module split is intact — `api.js` (fetch + token), `format.js` (numbers), `panes.js` (chart
  construction), `main.js` (boot/wiring). No extra modules; no drawing tools, indicator picker or replay.
- Task 5 ergonomics: `buildChart` returns the `panes` map, so adding a volume/RSI pane is
  `chart.addSeries(LC.HistogramSeries, OPTS, chart.addPane().paneIndex())` plus one key in `panes` — no
  restructuring. Series options live as module-level consts next to `CANDLE_OPTS`.

## Concerns

1. **Initial `fitContent()` when the page loads in a never-painted tab.** The very first load happened while
   the browser pane was still 0-sized; the chart then kept `barSpacing` at its 0.5 floor and the candles sat
   in the right-hand third of the canvas until the next load. Every load into a visible tab (all later
   checks) fits correctly, and any timeframe/symbol switch fixes it. I left it alone rather than add
   resize-refit machinery the brief does not ask for, but if opening `/chart` in a *background* tab matters,
   a later task may want a one-time refit on the chart's first real resize.
2. `postJSON` is written and exported but has no caller yet in this task (Tasks 7/8 write drawings). It is
   part of the declared interface, so it ships now; it was exercised only by reading the dashboard's
   equivalent, not by a live write.
3. The brief's `CHART_OPTS` const became a `chartOpts(LC)` function for the enum-timing reason explained
   above. Values are unchanged; flagging it because it is a visible difference from the brief's snippet.

---

# Fix report — review round 1

Three Important findings, all addressed. The five deferred minors were left untouched, as instructed.
No browser re-check (the original one stands); nothing user-visible changed.

## FINDING 1 — static modules served without `Cache-Control`

**Changed `src/break_signal/journal/web.py`** — added an `on_response_prepare` hook next to the static
route, so every `/static/` response carries the same revalidate rule as `/` and `/chart`:

```python
    async def static_no_cache(request, response):
        # add_static sends only ETag/Last-Modified, which lets a browser cache a
        # module heuristically: after a release /chart would revalidate while its
        # JS silently did not, loading the new page against stale modules. Same
        # revalidate rule as `index` and `chart_page`, applied to their assets.
        if request.path.startswith("/static/"):
            response.headers.setdefault("Cache-Control", "no-cache")

    app.on_response_prepare.append(static_no_cache)
```

`setdefault` so an explicitly-set header (should a later route set one) is never clobbered, and the path
guard keeps the hook off the JSON APIs and the two pages, which set their own.

**Changed `tests/test_chart_page.py`** — `test_modules_are_served_as_javascript` now also asserts
`"no-cache" in r.headers.get("Cache-Control", "")` for all four modules.

## FINDING 2 — the traversal test passed trivially

**Changed `tests/test_chart_page.py`** — `test_static_route_does_not_escape_the_static_dir` is now
parametrised over three pre-encoded paths, sent with `yarl.URL(path, encoded=True)` so the dots survive the
client: `/static/%2e%2e/%2e%2e/config.py`, `/static/..%2f..%2fconfig.py` and
`/static/chart/%2e%2e/%2e%2e/%2e%2e/config.py`. Each must return 403/404 **and** the body must not contain
`WebCfg`, a class only `config.py` defines — so a leak fails the test even on an odd status.

**No security finding: nothing outside `STATIC` is served.** I proved the hardened test is not vacuous with
a throwaway probe that prints the raw path the server actually received
(`C:\Users\embri\AppData\Local\Temp\claude\a75dc2bd36252df7\626ba279-79e1-4e40-9dc1-8cc39fc16f4b\scratchpad\probe_static.py`,
scratch only, not part of the diff):

```
/static/../../config.py                       sent=/config.py                      -> 404 len=14 leak=False
/static/%2e%2e/%2e%2e/config.py               sent=/static/%2e%2e/%2e%2e/config.py -> 404 len=14 leak=False
/static/..%2f..%2fconfig.py                   sent=/static/..%2f..%2fconfig.py     -> 404 len=14 leak=False
/static/chart/%2e%2e/chart.html               sent=/static/chart/%2e%2e/chart.html -> 200 len=3841 leak=False
/static/chart/api.js                          sent=/static/chart/api.js            -> 200 len=1897 leak=False
```

Row 1 confirms the review's diagnosis exactly: the plan's path left the client as `/config.py`, so the
static route never saw it. Rows 2-3 show the hardened paths arriving still encoded and being refused.
Row 4 is the control that makes the test meaningful: `/static/chart/%2e%2e/chart.html` returns **200** —
the encoded dots are decoded and resolved by the static route, walking up from `chart/` to `static/` and
serving a file that is still inside the directory. So the dots do reach the path-resolution logic, and the
404s on rows 2-3 are aiohttp's containment check (`filepath.relative_to(self._directory)`) refusing to
leave `STATIC`, not a client-side rewrite.

## FINDING 3 — the v4-removal guard checked the wrong file

**Changed `tests/test_chart_page.py`** — kept the existing `chart.html` assertion and added
`test_served_modules_keep_the_v5_and_units_contract`, which asserts against the **served** module text:

- `panes.js` contains `addSeries(` and none of `addCandlestickSeries`, `addLineSeries`,
  `addHistogramSeries`, `.setMarkers(`
- `main.js` contains neither `/1000` nor `/ 1000`
- `format.js` contains `0.001`, the piecewise band that must mirror Python `price_decimals`

No production code needed changing for this finding — the guards pass against the modules as committed.

## Tests run

Covering test, `python -m pytest tests/test_chart_page.py -q`:

```
.........                                                                [100%]
9 passed in 0.65s
```

(6 → 9: the traversal test is now 3 parametrised cases, +1 new contract test.)

Full suite, `python -m pytest tests/ -q -m "not live"`:

```
........................................................................ [ 75%]
........................................................................ [ 93%]
.......................                                                  [100%]
383 passed, 4 deselected in 8.74s
```

380 → 383, matching the three added cases exactly. No regressions, no warnings.

## Files changed in this round

- `src/break_signal/journal/web.py` (+10 lines: the `static_no_cache` hook and its registration)
- `tests/test_chart_page.py` (Cache-Control assertion; hardened + parametrised traversal test; new
  module-contract test; `yarl.URL` import)
