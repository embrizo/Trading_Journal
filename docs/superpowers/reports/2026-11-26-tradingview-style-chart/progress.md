# SDD ledger — plan: docs/superpowers/plans/2026-11-26-tradingview-style-chart.md

**Spec:** `docs/superpowers/specs/2026-11-26-tradingview-style-chart-spec.md` (read; binding authority)
**Worktree:** `G:\7Days\Trading_Journal\.claude\worktrees\tradingview-chart`
**Branch:** `worktree-tradingview-chart` (base `origin/main` @ fa5d7c0 + cherry-picked plan 025dea5)
**Baseline:** 344 passed, 3 skipped — matches session 12's recorded count. Clean.
**Interpreter:** `C:\Users\embri\AppData\Local\hermes\hermes-agent\venv\Scripts\python.exe` (3.11.15).
Handoff says do NOT install into it. `tests/conftest.py` puts the **worktree's** `src/` on
`sys.path`, so tests exercise worktree code — verified. pandas/mplfinance/matplotlib absent and
not needed by the baseline.
**Tooling note:** no Git Bash on this machine (MinGit) and WSL bash cannot resolve `G:\` paths,
so the skill's documented no-bash fallback is used. PowerShell stand-in for sdd-workspace /
task-brief / review-package lives at
`C:\Users\embri\AppData\Local\Temp\claude\a75dc2bd36252df7\626ba279-79e1-4e40-9dc1-8cc39fc16f4b\scratchpad\sdd.ps1`
(verified: fences balanced, 10 task headings, brief boundaries correct).

---

## Pre-flight conflict scan (run once, before Task 1)

### Pairs sharing a file or an interface

| Tasks | Produced → consumed | Finding |
|---|---|---|
| 1 → 3 | `JournalDB.drawing_add/update/remove/drawings_for/drawings_clear` → handler + `Tools.drawings` | Clean. Signatures identical in both Interfaces blocks. |
| 1 → 8 | `drawings.kind` CHECK (6 kinds) → persisted primitive classes | Clean. T7 ships 2 (trendline, hline), T8 ships 4 (ray, rect, fib, text) = 6. `measure` excluded from both CHECK and registry. |
| 2 → 3 | both edit `web.py` and `tools.py` | Clean, sequential. T2 touches `api_chart`/`api_config`; T3 adds routes + `_make_drawings_handler` + `Tools.drawings`. No overlapping lines. |
| 2 → 4 | `price_decimals` (py) ↔ `priceDecimals` (js); `/api/config` `exchange`+`params` | Clean after self-review fix. The Task-2 parametrised table is the shared contract both must satisfy. |
| 2 → 5 | `indicators.{rsi14,rsi_sma14,vol_sma20}` | Clean. Keys identical in both tasks. Warmup verified NaN → dropped (see Ruling 6). |
| 2 → 6 | `params` for the indicator badge; the ms/seconds units table | Clean after self-review fix (units table added to T2, T6 Step 4 corrected). |
| 3 → 7 | `GET/POST /api/drawings` → `DrawingStore` | Clean. Request/response shapes pinned in T3's tests. |
| 4 → 5 | `buildChart(container)` return shape | Clean, declared extension: `{chart,price,panes}` → `{chart,price,volume,rsi,rsiMa,panes}`. |
| 4 → 6 | `main.js` `loadChart`; `format.js` `priceDecimals` | Clean, sequential edits to the same file. |
| 4 → 7 | `api.js` `postJSON`/`tokenStore`; `chart.html` rail markup | Clean. T4 ships the rail as an empty placeholder; T7 fills it. |
| 4 → 9 | `cfg.writes` (already returned by existing `api_config`) | Clean. No new server field needed. |
| 5 → 6 → 7 → 9 | all edit `main.js` | Clean, strictly sequential; no parallel dispatch. |
| 7 → 8 | `DrawingPrimitive` base, `KINDS` registry, rail markup | Clean after self-review fix (T7 now declares `KINDS`). |
| 7 → 9 | `attachToolbar(el,{onTool})` → `(el,{onTool,canWrite})`; `DrawingStore.update(id,points,style)` | Clean, declared extension in both Interfaces blocks. |
| 8 → 9 | `drawings.js`, `chart.html` | Clean, sequential. |
| 4 → 10 | lightweight-charts version string | Clean. Different files (`chart.html` vs `dashboard.html`); T10 brings the dashboard to the same 5.3.0 pin. |

### Per-task self-consistency

| Task | Tests vs code specified; files created vs later touched | Finding |
|---|---|---|
| 1 | 6 tests ↔ 5 methods + CHECK constraint | Agrees. `test_rejects_unknown_kind` requires the CHECK to exclude `measure` — it does. |
| 2 | 4 tests ↔ `indicator_series`, `price_decimals`, `bar_seconds`, `_chart_rest`, `_params_dict` | Agrees. See Rulings 1 and 6. |
| 3 | 9 tests ↔ handler + routes + `Tools.drawings` + MCP | Agrees. See Ruling 2. |
| 4 | 6 tests ↔ 2 routes + 4 modules + page | Agrees. `addCandlestickSeries not in body` is trivially true (logic lives in modules) — weak but harmless; the load-bearing assertions are the v5 pin and `type="module"`. |
| 5 | 1 test ↔ 2 panes + 3 series | Agrees. See Ruling 3. |
| 6 | 1 test ↔ `legend.js` + overlay port | Agrees. |
| 7 | 2 tests ↔ base + 2 primitives + store + toolbar | Agrees. Covers Review Focus 3 and 4. |
| 8 | 2 tests ↔ 5 primitives + registry + rail | Agrees. See Ruling 4. |
| 9 | 2 tests ↔ `canWrite`/`readOnly` + shortcuts | Agrees. Covers Review Focus 5. |
| 10 | 2 modified tests ↔ dashboard migration + docs | Agrees. Optional by design; see Ruling 7. |

### Rulings

- **Ruling 1 (T2):** the test's `monkeypatch.setattr(..., raising=False)` becomes `raising=True`.
  — `_chart_rest` is created in the same task, so strict is correct and catches a misnamed
  attribute. — If wrong: the test errors instead of failing at Step 2; same signal, noisier.
- **Ruling 2 (T3):** `test_tools_drawings_resolves_aliases` may drop the unused `app, db = _app()`
  and build `JournalDB(":memory:")` directly. — The alias assertion is the requirement; an unused
  app is review noise. — If wrong: nothing; purely cosmetic.
- **Ruling 3 (T5):** `chart.addPane()` must be written in the no-argument form, exactly twice.
  — The brief asserts `js.count("addPane()") == 2`; v5's optional `preserveEmptyPane` is not
  wanted. — If wrong: the test fails immediately and visibly.
- **Ruling 4 (T8):** the word `measure` must not appear anywhere in `drawings.js`, comments
  included; its explanatory comment belongs in `toolbar.js` or `primitives/measure.js`.
  — The brief asserts `"measure" not in store` to guarantee it is never persistable, matching
  Task 1's CHECK. — If wrong: trivial, immediately diagnosable test failure.
- **Ruling 5 (all JS tasks):** source-text assertions on served `.js` are **mandated**, not a
  defect. — Global Constraints: no JS harness exists and none is being added; JS is verified by
  served-bytes assertions plus a browser smoke check. Each reviewer gets this constraint verbatim
  as its attention lens. — If wrong: a reviewer raises it and I adjudicate in the review loop.
- **Ruling 6 (T2):** warmup handling is settled — `core/indicators.sma` and `.rsi` both return
  NaN for undefined leading bars (verified in source), so filtering non-finite values drops
  warmup and `len(rsi14) < len(candles)` holds. `tests/helpers.descending_resistance(n=66)`
  supplies enough bars for RSI14 + SMA14 + volSMA20. — If wrong: Task 2's test fails at Step 6,
  before anything depends on it.
- **Ruling 7 (T10):** execute Task 10. — It is in the plan and the user did not opt out; it
  removes the second charting-library version. — If wrong: it is the last task and separable, so
  it can be reverted alone without touching `/chart`.
- **Ruling 8 (setup):** the worktree branched from `origin/main`, which lacked the plan commit, so
  f0a0391 was cherry-picked in as 025dea5 rather than pushing to a shared branch. — Pushing to
  `origin/main` is a stop-and-ask side effect; cherry-picking is local and reversible. — If wrong:
  a duplicate docs commit resolves itself on merge.

**Scan verdict:** no contradictions between tasks or against Global Constraints. Eight rulings
recorded, all low-cost. Proceeding to Task 1.

---

## Task log

- **Ruling 9 (bookkeeping, raised by Task 1's implementer):** the two test invocations have
  different, both-correct counts, and my Task-1 dispatch quoted one next to the other's command.
  Verified directly — the repo has **347 tests before this plan, 353 after Task 1**:
  | invocation | before Task 1 | after Task 1 |
  |---|---|---|
  | `python -m pytest tests/ -q` | 344 passed, 3 skipped | 350 passed, 3 skipped |
  | `python -m pytest tests/ -q -m "not live"` | 343 passed, 4 deselected | 349 passed, 4 deselected |
  Four tests carry the `live` marker; unfiltered, 3 of them skip and 1 passes. Nothing regressed.
  — Dispatches from Task 2 on quote the `-m "not live"` figures, since that is the command given.
  — If wrong: an implementer chases a phantom regression; costs one round trip.

### Task 1 — `drawings` table and DB methods

- BASE `025dea5` → HEAD `bdfd63a` (1 commit: *feat(journal): drawings table + CRUD for the chart page*)
- Implementer (sonnet) returned DONE_WITH_CONCERNS; the sole concern was the count discrepancy
  above, adjudicated as a defect in my dispatch text, not in the code. Per
  `handling-reports.md` an observation-class concern is noted and review proceeds.
- Review package: `review-025dea5-bdfd63a.md`. Task reviewer (sonnet): **✅ spec compliant,
  Approved**, no Critical and no Important findings. Verified all five signatures, decoded
  `points`/`style`, `created_ts` untouched by update, `rowcount`-based return values, CHECK
  rejects `measure`, `_MIGRATIONS`/`SCHEMA_VERSION` untouched, no new dependency.
- **Parked Minor A — carry into Task 3:** `drawing_update(id)` with both `points` and `style`
  None still bumps `updated_ts` and returns True. Harmless at the DB layer, but Task 3's
  `POST /api/drawings` must not let an `action: "update"` with neither field through as a
  success — its validation step owns this.
- **Parked Minor B — by design, no action:** `style` cannot be reset to NULL, because None means
  "unchanged" in the briefed signature. Accepted; no drawing needs to clear its style.
- **Parked Minor C — no action:** `assert after["updated_ts"] >= before["updated_ts"]` is weak
  (`>=` also holds when unchanged). Plan-mandated wording; the same test still pins the real
  behaviour (points changed, `created_ts` preserved), so it is not a test that asserts nothing.
  Tightening it would need a monkeypatched `now_ms` — not worth the coupling.
- **Verified for Task 2 while reviewing:** all 15 field names planned for `_params_dict`
  exist on `core/params.Params` (frozen dataclass). No correction needed.

**Task 1: complete (commits 025dea5..bdfd63a, review clean)**

### Task 2 — indicator series + price precision on `/api/chart`

- BASE `bdfd63a`. Implementer (sonnet) dispatched.

### Environment findings (verified during Task 2, affect Tasks 4-9)

- **`.js` serves as `application/javascript`** on this machine (`mimetypes.guess_type`), so
  Task 4's Content-Type assertion is safe. No `mimetypes.add_type` call is needed.
- **OKX is DNS-blocked here** (`getaddrinfo failed` for `www.okx.com`), as the handoff records.
  **Binance futures is reachable** — `SOL-USDT-SWAP` → 60 bars @ 70.85, `BTC-USDT-SWAP` → 60686.8.
- **`PEPE-USDT-SWAP` cannot be charted from this machine at all.** `binance_rest.to_symbol`
  maps it to `PEPEUSDT`, but Binance futures lists PEPE as `1000PEPEUSDT` (a 1000-unit lot, and
  therefore a ~1000× different price scale). HTTP 400 `Invalid symbol`.

- **Ruling 10 (binds Tasks 4-9):** browser-verification steps use **`SOL-USDT-SWAP`** as the
  primary symbol and **`BTC-USDT-SWAP`** as the second symbol for Task 7's drawing-scoping check,
  in place of the brief's `PEPE-USDT-SWAP`. Everything else in those steps is unchanged.
  — PEPE is unreachable here, and no Binance futures symbol exercises the 10-decimal path anyway
  (the tiny coins are all 1000-prefixed, landing around 0.0035 → 6 decimals). The sub-1e-5
  requirement is pinned where it actually lives: server-side by Task 2's parametrised
  `price_decimals` table, and client-side by evaluating `priceDecimals(0.0000035468) === 10` in
  the browser console, neither of which needs network.
  — If wrong: PEPE's *rendering* is not visually confirmed until the user opens `/chart` on the
  GCP VM, where OKX works. Flag this in the Task 10 handoff update.
- **Parked — pre-existing, out of scope, tell the user:** `to_symbol` cannot express Binance's
  1000-prefixed symbols, so the `exchange: binance` fallback silently cannot chart PEPE, SHIB,
  BONK or similar. Not introduced by this plan and not in its scope; worth a follow-up.

### Task 2 (cont.) — two plan defects found by the implementer, both verified by me

- Implementer (sonnet) returned DONE_WITH_CONCERNS at `9a60f50`; 12 focused tests pass,
  full suite **361 passed, 4 deselected** (349 + 12). Both concerns are **defects in my plan**,
  not in the code, and I reproduced both before accepting them.
- **Ruling 11 — the plan's Step 4 was wrong.** It said to compute `sma(rsi14, 14)` directly.
  `core.indicators.sma` builds a cumulative sum, and one NaN poisons every later element, so the
  naive call returns an all-NaN array. Measured: **0 finite values of 66.** The shipped fix
  averages RSI's finite tail and re-pads the warm-up with NaN, leaving `core/` untouched —
  correct, because `core` is in Pine parity and pinned by golden tests. Verified after the fix:
  53 RSI points, 40 MA points, MA starting 13 bars later, every emitted value finite.
  — If wrong: caught by the brief's own `rsi_sma14[0]["time"] > rsi14[0]["time"]` assertion,
  which is what surfaced it.
- **Ruling 12 — the plan's prose was loose; its table is the contract.** "~5 significant digits"
  does not describe the table: the band `0.001 <= p < 1` yields 4 significant digits (0.7109,
  0.064, 0.006416) and every other row 5. The shipped `price_decimals` is
  `4 - floor(log10 p)`, with `3 - floor(log10 p)` inside that band, clamped to `[2, 12]`.
  Verified against all 9 rows: **no mismatches**, and `0.0000035468 -> 10 dp -> 0.0000035468`.
  — **Carry into Task 4:** `format.js`'s `priceDecimals` must mirror the sub-dollar band exactly,
  or the axis and the legend will disagree with the server on sub-dollar coins.
  — If wrong: the parametrised table test fails loudly on both sides.
- Review package: `review-bdfd63a-9a60f50.md`. Task reviewer (sonnet): **✅ spec compliant,
  Approved**, no Critical and no Important. Confirmed the RSI-SMA workaround is a genuine
  14-period SMA starting exactly 13 bars after RSI (window neither shortened nor shifted), that
  `price_decimals` guards non-finite/non-positive input, and that `core/` is untouched.
- **Both ⚠️ items resolved by me** (per `cannot-verify.md`), neither a gap:
  - dashboard tests untouched and passing — `git diff --name-only` shows only `config.py`,
    `tools.py`, `web.py`, `tests/test_chart_api.py`; ran the three dashboard files: **18 passed**.
  - `descending_resistance` bar count — already measured: 66 bars → 53 RSI points, 40 MA points.
- `Task 2: minor (deferred): tools.py:126 — an unrelated edit merged two dict lines in`
  `snapshot_from_candles` ("candles": n,        "price": price,). Cosmetic, no runtime effect,
  but it is a formatting regression in the coach's market_snapshot path. One-line revert.
- `Task 2: minor (deferred): tests/test_chart_api.py — the rsi_sma14 offset is asserted only as`
  `"starts strictly later", so a shifted or shortened window would still pass. Given Ruling 11,`
  `this is the one place a silent numeric regression could hide. Assert exactly 13 bars.`
- `Task 2: minor (deferred): no test pins the too-short-series case (expected: empty lists).`
  `The code handles it correctly; it is simply unpinned.`
- `Task 2: minor (deferred): price_decimals can misplace the exponent within ~1 ulp of a power`
  `of ten; worst case one decimal place. Reviewer judged no change needed; I agree.`
- Minors do not enter the fix loop (per `fix-loop.md`); the final whole-branch review triages
  this list. The first two are worth sweeping in the final fix wave.

**Task 2: complete (commits bdfd63a..9a60f50, review clean, 4 minors deferred)**

### Task 3 — `/api/drawings` + coach tool

- BASE `9a60f50`. Implementer (sonnet) dispatched.
- Carries **Task 1's parked Minor A**: the handler must reject an `action: "update"` carrying
  neither `points` nor `style`, because `JournalDB.drawing_update` would otherwise bump
  `updated_ts` and report success for a no-op.

### Shared verification config (prepared for Tasks 4-9)

`config.yaml` written at the worktree root — **gitignored** (`.gitignore:2`), contains no secrets:
notifications off, `render_chart: false`, `exchange: binance`, one `SOL-USDT-SWAP 1D` watch,
`web.enabled` on `127.0.0.1:8787`, and `write_token: localdevtoken0000000000000000000` so the
drawing tools can be exercised. Verified it loads: `load_config` returns the expected watches,
aliases and params (`pivot_len=5`, `atr_break=0.3`). Tasks 4-9 use this for their browser steps
rather than each inventing one.

- **Server smoke-test done (after Task 3's commit) — two findings that bind Tasks 4-9:**
  1. **`python -m break_signal -c config.yaml` fails with `No module named break_signal`.** The
     package is not installed and only `tests/conftest.py` puts `src/` on `sys.path`. The correct
     invocation in this worktree is **`$env:PYTHONPATH="src"` first**. With it, `/health` returns
     `HTTP 200 {"ok": true, ...}`. Every browser-verification step must set it.
  2. The log fills with `ClientConnectorDNSError: Cannot connect to host www.okx.com` even though
     `exchange: binance`. That is `PriceFeed`, the watchlist poller, which is OKX-priced
     regardless of `cfg.exchange` (session 10's design). Harmless and isolated — implementers
     should not chase it.

### Task 3 review — ❌ spec, 1 Important → fix loop

- Task reviewer (sonnet): **❌ Issues found**, Task quality **Needs fixes**. One Important, seven
  Minor. The Important is the binding-constraint violation: `api_drawings` and the POST
  `add`/`clear` branches only `.strip().upper()` the symbol instead of resolving it through
  `tools._sym`, so a drawing stored under an alias is invisible to the coach's `Tools.drawings`
  path (and vice versa).
- **Both ⚠️ items resolved by me** (per `cannot-verify.md`):
  - *Does `Tools._sym` raise on an unknown symbol?* **No.** It is `resolve_symbol(tok, aliases)`:
    returns the alias target on a case-insensitive match, else the input upper-cased as typed.
    Measured: `SOL`/`sol` → `SOL-USDT-SWAP`, `WEIRD` → `WEIRD`, `weird-thing` → `WEIRD-THING`.
    So `_sym` is a strictly-better drop-in for `.strip().upper()` — cannot throw, preserves
    today's behaviour for non-aliases. This made the fix low-risk; passed to the implementer.
  - *DB CHECK on `measure`, `drawing_*` semantics* — Task 1 territory, already verified by me and
    by Task 1's reviewer. Not a gap.
- `Task 3: fix round 1/5 dispatched — 1 Important (symbol canonicalization at the HTTP edge) +`
  `1 bundled Minor (JSON null becoming the literal string "NONE"/"None", which lives on the exact`
  `lines the Important fix rewrites). Original implementer resumed.`
- **Ruling 13:** bundling that one Minor into an already-triggered round is deliberate. It sits on
  the same two lines as the Important fix, so splitting it would mean touching those lines twice.
  It does not trigger or extend the loop. — If wrong: the re-review sees a slightly wider diff
  than the finding strictly required.
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 3: minor (deferred): raw "SELECT symbol, tf FROM drawings" in web.py couples the web`
    `layer to the table schema; a JournalDB.drawing_get(id) would be cleaner.`
  - `Task 3: minor (deferred): a non-numeric id yields "invalid literal for int()" without naming`
    `the id field.`
  - `Task 3: minor (deferred): untested paths — 404 unknown id, GET 400 missing symbol/tf, clear,`
    `non-dict style, update-with-style-only.`
  - `Task 3: minor (deferred): test_tools_drawings_resolves_aliases builds an app it discards.`
  - `Task 3: minor (deferred): GET response omits n (consistent with the brief, which never asked`
    `for it).`
  - `Task 3: minor (deferred): TDD RED evidence is a tail only; the exact 404 text was not kept.`
- `Task 3: fix round 1/5 (2 addressed, 0 open — symbol canonicalization at the HTTP edge; JSON`
  `null stored as the string "NONE"/"None"; commits 1802fb7..71460d8)`
- Scoped re-review (sonnet): **all findings addressed, no new Critical/Important breakage**, no
  out-of-scope observations. Confirmed `_sym` applied at all three entry points (GET, POST `add`,
  POST `clear`), the gap-closing alias round-trip test posts `"pepe"` and reads it back via GET
  as `PEPE`/`pepe`/canonical *and* through `Tools.drawings`, and the `isinstance` guard rejects
  only the previously-buggy `null` while missing keys still hit the existing "required" branches.

**Task 3: complete (commits 9a60f50..71460d8, review clean after 1 fix round, 6 minors deferred)**

Suite now **374 passed, 4 deselected**.

### Task 4 — `/chart` page shell (first JS task)

- BASE `71460d8`. Implementer dispatched on **opus** rather than sonnet: this task fixes the ES
  module layout, the v5 call form and the `priceDecimals` mirror that Tasks 5-9 all build on, and
  JavaScript here has no automated safety net beyond served-bytes assertions.
- Carried into the dispatch: Ruling 10 (SOL/BTC, not PEPE), Ruling 12 plus the **verbatim
  `price_decimals` source** so the JS mirror is copied rather than re-derived, the
  `PYTHONPATH=src` invocation, the seconds-vs-milliseconds units table, and the verified v5
  export/method list.
- Implementer returned **DONE** at `ef088ad` — 7 files, +359 lines. RED `5 failed, 1 passed`
  (404 on `/chart` + all four modules missing) → GREEN `6 passed`; full suite **380 passed,
  4 deselected**, no warnings.
- **Real browser verification happened** (it drove the browser pane, not just pytest):
  `/chart?symbol=SOL-USDT-SWAP&tf=1H` rendered 500 candles in a 976×724 chart, header read
  `SOL-USDT-SWAP · 1H · BINANCE`, 1h/4h/D switched in place with the URL tracking, `BTC` resolved
  to `BTC-USDT-SWAP`, console clean. **`priceDecimals(0.0000035468)` returned `10` in the
  browser**, and all 9 contract rows plus guards and powers-of-ten matched Python — so Ruling 12's
  client/server mirror is confirmed on both sides despite PEPE being unchartable here.
- Three self-reported deviations/observations, passed to the reviewer to judge rather than
  pre-accepted by me:
  1. a never-painted background tab fits `fitContent()` against a 0-width canvas, leaving candles
     right-of-centre until the next load — correct on every visible load; no resize machinery added.
  2. the brief's `CHART_OPTS` constant shipped as a `chartOpts(LC)` function, because
     `crosshair.mode` / `LineStyle` read enums off the UMD global, which does not exist at
     module-evaluation time. Same values, same exported interface. **No Task 5 conflict** — Task 5's
     assertions cover `addPane()`, `setStretchFactor`, `HistogramSeries`, `LineSeries`,
     `createPriceLine` and the 30/70 guides, none of which reference `CHART_OPTS`.
  3. `postJSON` ships unused until Tasks 7/8 need it.
- Review package: `review-71460d8-ef088ad.md`. Task reviewer (sonnet): **Needs fixes** — spec
  checklist ✅ but 3 Important, 5 Minor. **Extensibility verdict was the one I cared most about:
  "Task 5 can add volume and RSI ... That requires no restructuring ... Nothing existing needs to
  be rewritten."** So the foundation holds for Tasks 5-9.
- **I verified independently** (not taking the agents' word): `dashboard.html` untouched since
  `025dea5`; zero v4 call forms in any new chart file; `panes.js` uses
  `chart.addSeries(LC.CandlestickSeries, CANDLE_OPTS, 0)`.
- **⚠️ resolved by me — spot-checked the running server**, which also confirmed Important #1:
  | path | status | Cache-Control | type |
  |---|---|---|---|
  | `/chart` | 200 | `no-cache` | text/html |
  | `/static/chart/main.js` | 200 | **(none)** | application/javascript |
  | `/` (dashboard) | 200 | `no-cache` | text/html |
- `Task 4: fix round 1/5 dispatched — 3 Important: (a) static modules served with no`
  `Cache-Control, so a deploy can load new HTML against stale JS; (b) traversal test passes`
  `trivially because aiohttp's client normalises the path before sending; (c) the v4-removal`
  `guard scans chart.html, which contains no series calls, so it can never catch a regression.`
- **Ruling 14 (plan-mandated, plan was wrong):** the traversal assertion must actually exercise
  traversal — send a pre-encoded path so the dots survive to the server. The spec requires the
  static route not escape its directory; the plan's assertion never tested that. Implementer told
  to **stop and report as a security finding** if a file outside `STATIC` turns out to be served,
  rather than loosening the assertion. — If wrong: a hardened test that still passes vacuously,
  caught by the re-review reading it.
- **Ruling 15 (plan-mandated, plan was wrong):** the v4 guard moves to where the risk lives.
  Source-text assertions are this project's mandated verification method *because* there is no JS
  harness, so they must target the served modules: `panes.js` has `addSeries(` and none of the
  dead names, `main.js` has no `/1000`, `format.js` has the `0.001` band. The `chart.html`
  assertion stays (harmless, covers a future inline script). — If wrong: a slightly wider test
  surface than strictly needed.
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 4: minor (deferred): loadChart has no staleness guard — rapid timeframe clicks can let`
    `an older response overwrite a newer one.`
  - `Task 4: minor (deferred): Enter plus the change event double-fires go(), sending two fetches.`
  - `Task 4: minor (deferred): buildChart runs outside try/catch, so a blocked CDN yields a blank`
    `page with no status message.`
  - `Task 4: minor (deferred): splitting fetchChart() from renderChart(d) would make Task 6 an`
    `addition rather than an edit; state.loadChart = loadChart is redundant.`
  - `Task 4: minor (deferred): a tf from the URL is not validated against TFS.`
  - `Task 4: minor (deferred): hidden-tab fitContent() fits a 0-width canvas (self-reported,`
    `reviewer agreed it is minor and correct on every visible load).`
- `Task 4: fix round 1/5 (3 addressed, 0 open — static-module caching; vacuous traversal test;`
  `v4 guard on the wrong file; commits ef088ad..8c9608b)`
- Scoped re-review (sonnet): **all findings addressed, no new Critical/Important breakage.**
  Confirmed the `on_response_prepare` hook is path-guarded to `/static/` only (it does not touch
  `/api/*`, `/` or `/chart`) and uses `setdefault`, so the explicit headers cannot be clobbered.
- **I verified the before/after myself against a running server** rather than relying on the
  agents: `/static/chart/main.js` had **no** `Cache-Control` before the fix and `no-cache` after,
  with `/chart` and `/` unchanged at `no-cache`.
- `Task 4: minor (deferred): the hardened traversal test has no positive control — the`
  `implementer's scratch probe showed /static/chart/%2e%2e/chart.html returns 200 (proving the`
  `dots are decoded and resolved, so the 404s are aiohttp's containment check), but that control`
  `is not in the committed test. Without it the test cannot distinguish a containment refusal`
  `from a routing 404. One assertion would make it airtight. New-in-fix-diff Minor, so it does`
  `not extend the loop.`

**Task 4: complete (commits 71460d8..8c9608b, review clean after 1 fix round, 7 minors deferred)**

Suite now **383 passed, 4 deselected**. `/chart` renders live candles in a browser.

### Task 5 — volume and RSI panes

- BASE `8c9608b`. Implementer (sonnet) dispatched — this extends an established structure rather
  than setting one, so it does not need the stronger model Task 4 had.
- Carried: the verbatim current `buildChart` shape, Ruling 3 (`chart.addPane()` in the no-argument
  form, exactly twice), the `indicators` keys and their **seconds** unit, `PYTHONPATH=src`,
  Ruling 10 (SOL not PEPE), and the list of `main.js` minors it must leave alone.
- Implementer returned DONE_WITH_CONCERNS at `a43a146`. RED `assert 0 == 2` on the `addPane()`
  count → GREEN 10 passed; full suite **384 passed, 4 deselected**. Browser: three stacked panes
  on one time axis, RSI with its two lines plus 30/50/70 guides, dragging the time axis moved all
  three together. I confirmed `panes.js` contains exactly 2 `addPane()` occurrences.
- **Ruling 16 — my plan's Task 5 was internally inconsistent.** Its test requires `main.js` to
  consume `vol_sma20`, but its `buildChart` return shape provides no series to draw it on. The
  implementer added a `volMa` series to resolve it. That is correct: TradingView's standard volume
  study includes its moving average, and the reference screenshot's volume band is that study.
  **The return shape is therefore `{chart, price, volume, volMa, rsi, rsiMa, panes}`** — carry
  this into Tasks 6, 7 and 9, not the plan's shorter list. — If wrong: a series nobody reads;
  trivially removable.
- **Ruling 17 — `priceScaleId: 'volume'` instead of the plan's `''` is accepted.** A named scale
  keeps the histogram and its MA on one scale so they stay aligned; the plan's `''` was an
  unconsidered default. — If wrong: cosmetic misalignment in one pane.
- Browser console showed one error, a 502 for `/api/chart?symbol=PEPE-USDT-SWAP`, which the
  implementer attributes to an earlier load in the same tab rather than its SOL loads. Consistent
  with Ruling 10 — PEPE genuinely 400s here. Passed to the reviewer to judge the attribution.
- Review package: `review-8c9608b-a43a146.md`. Task reviewer (sonnet): **✅ spec compliant,
  Approved**, no Critical and no Important. Confirmed 2 `addPane()`, correct `paneIndex`
  placement, stretch factors `[3,1,1]`, guides at 70/30 dashed + 50 dotted, volume coloured from
  `d.candles`, real guarding of empty arrays, no JS indicator arithmetic, `dashboard.html`
  untouched. Judged the return shape clean for Tasks 6-9 and the 502 attribution plausible.
- **Both ⚠️ resolved by me:**
  - `UP`/`DN` in `panes.js` are `#2a9d8f`/`#e76f51`, byte-identical to `CANDLE_OPTS.upColor`/
    `.downColor` — volume bars cannot disagree with candles.
  - `/api/chart` candle dicts carry `volume`, and `indicator_series` points are exactly
    `{"time": <int seconds>, "value": <float>}` — measured, not assumed.
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 5: minor (deferred): the RSI pane autoscales to its data, so when RSI sits around 40-60`
    `the 30/70 guides fall off-screen. TradingView pins RSI 0-100. This one bears directly on the`
    `user's stated goal ("exactly like TradingView") — strongest candidate in the final fix wave.`
  - `Task 5: minor (deferred): '"70" in js and "30" in js' is near-vacuous; the 50 mid line,`
    `the [3,1,1] stretch values and the paneIndex placement are unpinned.`
  - `Task 5: minor (deferred): addPane() return values are discarded and panes re-fetched`
    `positionally via chart.panes(); the returned IPaneApi would remove the order coupling.`
  - `Task 5: minor (deferred): stray "100.00" label on the volume pane's unused default right`
    `scale; hide it or move volume onto that scale.`
  - `Task 5: minor (deferred): main.js state initialiser lists only chart/price/panes, so it is`
    `incomplete as documentation for Tasks 6-9 (Object.assign fills the rest at runtime).`
  - `Task 5: minor (deferred): volumeData shaping helper lives in panes.js, blurring the`
    `"panes builds / main feeds" split.`

**Task 5: complete (commits 8c9608b..a43a146, review clean, 6 minors deferred)**

Suite **384 passed, 4 deselected**.

### Ruling 18 — a conflict my own Ruling 15 created, caught before dispatching Task 6

Ruling 15 added a committed assertion that `main.js` contains neither `/1000` nor `/ 1000`. That
guard is right for candle and indicator times, which arrive in **seconds**. But **Task 6 must
divide `snapshot.lines[].anchor_ts`/`.last_ts`, `signals[].candle_ts` and `trades[].opened_ts`/
`.closed_ts` by 1000**, because those arrive in **milliseconds** — and Task 6's overlay code lives
in `main.js`. As written, Task 6 cannot satisfy both.

**Decision:** add `msToSec(ms)` to `format.js` and have Task 6 call it for every millisecond
field. The division then lives in one named place instead of scattered magic arithmetic, the unit
boundary becomes self-documenting, and Ruling 15's assertion stands unchanged — still catching
anyone who dividies a candle time inline. Task 6 also extends the module-contract test to assert
`main.js` references `msToSec`, so the conversion is pinned positively rather than only by the
absence of a literal.

— If wrong: the alternative was relaxing the `/1000` assertion, which would have retired the only
guard standing between the two timestamp units. This keeps the guard and improves readability.
Cost of being wrong is one extra tiny exported function.

### Task 6 — crosshair legend, indicator badge, engine lines and markers

- BASE `a43a146`. Implementer (sonnet) dispatched, carrying Ruling 16's corrected `buildChart`
  shape, Ruling 18, and the full units table.
- Implementer returned DONE_WITH_CONCERNS at `aa5ef85`; 12 focused, full suite **386 passed,
  4 deselected**. Browser (fresh tab, SOL 1D): legend followed the crosshair and held the last bar
  on exit, badge read the engine params, 5 engine lines drawn, console clean.
- Task reviewer (sonnet): **✅ spec compliant, Approved**, no Critical and no Important.
  Confirmed `msToSec` applied to exactly the five millisecond fields and to no seconds field, the
  marker handle created once and reused, line series cleared on every reload, and the last-bar
  fallback holding even over whitespace past the data.
- **I seeded the journal with real data rather than leaving markers unverified.**
  `replay.py --symbol SOL-USDT-SWAP --exchange binance --tf 1D --limit 500 --to-journal` →
  **21 signals** (10 up / 11 down) stored. The implementer had only been able to stub `window.fetch`
  with synthetic timestamps, because this worktree's journal was empty.
- **Both ⚠️ resolved against the live API with that real data:**
  - *Do signal objects carry the field names the marker code assumes?* **Yes** — the payload keys
    are `id, source, symbol, exchange, tf, event, side, line_id, price, line_price, atr_dist,
    touches, age_bars, vol_ratio, rsi, candle_ts, created_ts`. (`direction`/`r_multiple` are trade
    fields; `trades` is 0 here, but `trade_dict` is the same serializer `dashboard.html` already
    consumes under those names.)
  - *Can `anchor_ts >= last_ts` crash `setData`?* **No, and it is structurally impossible.** All 5
    live lines were strictly ascending with no nulls, `last_ts` always the newest bar. By
    construction `anchor_ts` is pivot A's open time, pivot A precedes pivot B by at least
    `min_bars` (10), and pivot B is itself confirmed `pivot_len` bars back — so an anchor sits
    ≥ 15 bars behind the last bar and can never equal it.
  - Live units confirmed end to end: candles `1752451200` (10 digits, seconds), indicators
    `1753574400` (seconds), `candle_ts` `1794614400000` and `anchor_ts` `1786838400000`
    (13 digits, milliseconds). **Ruling 18's boundary is correct against real data.**
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 6: minor (deferred): a failed load clears lines/markers/OHLC but leaves stale #badge text.`
  - `Task 6: minor (deferred): drawLines sits inside the main try, so one malformed overlay line`
    `blanks all candles and indicators — overlay failure should degrade only the overlay.`
  - `Task 6: minor (deferred): the msToSec test only checks the name appears; it would still pass`
    `if one of the five ms fields were left unconverted or applied to a seconds field. A regex`
    `count (>=5 occurrences, each wrapping a named field) would pin it.`
  - `Task 6: minor (deferred): the ".setMarkers(" dead-helper check runs only on panes.js, so a`
    `regression to state.price.setMarkers( in main.js would not be caught.`
  - `Task 6: minor (deferred): UP/DN colour constants duplicated in legend.js and main.js.`
  - `Task 6: minor (deferred): drawLines/buildMarkers (~45 lines) could move to overlays.js.`

**Task 6: complete (commits a43a146..aa5ef85, review clean, 6 minors deferred)**

Suite **386 passed, 4 deselected**. Journal now holds 21 real SOL 1D signals.

### Task 7 — drawing primitives: base, trendline, horizontal line

- BASE `aa5ef85`. Implementer dispatched on **opus** — this is the hardest task in the plan
  (a v5 series-primitive base class, hit-testing, drag, and the full persistence loop), and
  Review Focus items 3 and 4 both live here.

> ## ⛔ RUN HALTED HERE — usage limit reached, 2026-11-26
>
> The Task 7 implementer was **stopped mid-work** (its last words: "Now wire `loadChart` and
> `boot`"). Its partial output was committed as **`7be6ce0`**, a WIP commit, so nothing is lost.
> **`7be6ce0` is NOT a completed task and has NOT been reviewed.**
>
> **State at the halt:** suite **388 passed, 4 deselected** — green, nothing broken. Tasks 1-6 are
> complete and reviewed clean (`aa5ef85` is the last reviewed commit).
>
> **Written and serving** (Task 7's two pytest assertions already pass against the served bytes):
> `primitives/base.js`, `primitives/trendline.js`, `primitives/hline.js`, `drawings.js`
> (`DrawingStore` + `KINDS`), `toolbar.js`, and the rail markup in `chart.html`.
>
> **Not done for Task 7:**
> 1. Wiring into `main.js` — pointer handlers for draw/select/drag, `store.load(symbol, tf)` after
>    `setData`, `store.detachAll()` before it and in the `catch` block.
> 2. The six-point browser persistence check (draw → refresh → switch to BTC → switch back →
>    drag past the last bar → delete → confirm no row written against the other symbol).
> 3. The task review, and any fix round it produces.
>
> **To resume:** re-dispatch Task 7 from `task-7-brief.md` telling the implementer that `7be6ce0`
> already contains its modules and only the `main.js` wiring plus browser verification remain —
> then continue to Tasks 8, 9 and 10, then the final whole-branch review. Every ruling and
> deferred minor above still applies. The brief files for all ten tasks are already generated in
> this directory.
>
> **RESUMED 2026-11-26 (limit reset).** The original Task 7 agent could not be revived
> ("stopped and won't be resumed"), so a fresh opus implementer was dispatched carrying the brief,
> the precise inherited state, and the six browser checks — the sanctioned fallback in
> `fix-loop.md` when a live subagent cannot be messaged. Measured before dispatching: `main.js`
> already references `DrawingStore`, `detachAll` and `attachToolbar` but **not** `subscribeClick`,
> so the pointer/interaction layer is the unfinished part. No `task-7-report.md` was ever written,
> so the code is the only record of the inherited work — the new implementer was told to verify
> that assessment itself and to distinguish inherited from new work in its report.
>
> **TASK 7 FINISHED at `cf827ca`.** The halt above is historical; the run continued.
>
> **Environment facts a resuming session needs** (all verified this run, do not re-derive):
> `PYTHONPATH=src` is required to start the service; OKX is DNS-blocked here so `config.yaml`
> uses `exchange: binance`; `PEPE-USDT-SWAP` cannot be charted on this machine (Binance lists it
> as `1000PEPEUSDT`) so verification uses SOL and BTC; the journal holds **21 real SOL 1D
> signals** I seeded via `replay.py --to-journal`.

- Second implementer (opus) returned **DONE** at `cf827ca`. 14 focused tests; full suite
  **388 passed, 4 deselected** — exactly baseline, because the brief's two tests shipped in the
  WIP commit. Tree clean.
- **All six browser persistence checks passed individually**, with real measurement rather than
  assertion: a drawing survived a hard refresh; vanished on BTC and returned on SOL; an endpoint
  dragged past the newest candle rendered via the `logicalToCoordinate` fallback **with
  `timeToCoordinate === null` observed live**; select + Delete worked; the API *and* the whole
  `drawings` table held SOL rows only, never BTC; console clean. It also measured **30
  pointermoves → exactly 1 POST**, which is the "no POST per pixel" constraint verified rather
  than assumed.
- **Ruling 19 — my dispatch assessment was wrong and the implementer corrected it.** I grepped
  `main.js` for `subscribeClick`, found it absent, and inferred the pointer layer was unfinished.
  The inherited code was in fact complete, built on DOM pointer events via `attachDrawTools()` —
  **the better design**, because `subscribeClick` has no press/release pair and so cannot express
  a drag. My grep was a proxy that measured the wrong thing. The reviewer was told explicitly not
  to treat my framing as a requirement. — If wrong: none; the correction is strictly better and
  the code is what shipped.
- **Three real bugs the second pass found in the inherited WIP** (none of which any pytest
  assertion could have caught — this is what the browser check bought):
  1. `attachPrimitive` does not schedule a repaint in v5.3.0, so drawings adopted after a symbol
     switch were attached and correctly positioned but **invisible**. The most serious, and it
     sits exactly in Review Focus 3's territory.
  2. The second click committed the last *hover* position rather than the press, saving
     degenerate zero-length drawings.
  3. The cursor press's `preventDefault` suppressed the focus change, so after using the symbol
     box `Delete` edited the input instead of deleting the selection.
- Self-reported concerns passed to the reviewer: a milliseconds-wide race where a drag begun
  inside the add-POST round trip is not persisted (`endDrag` bails on `id == null`); `api.js`
  depending on `window.prompt()` for the write token (pre-existing, fails honestly); and `at(e)`
  assuming `#chart`'s origin is the price-pane origin, true only while the left price scale is
  hidden.
- `Claude_HANDOFF.md` deliberately untouched — the implementer flagged it, correctly. **Task 10
  owns that update**, and the repo's `CLAUDE.md` requires it at the end of any session doing real
  work.
- Review package: `review-aa5ef85-cf827ca.md`, spanning **both** `7be6ce0` and `cf827ca` since the
  WIP was never reviewed. Task reviewer (opus): **Needs fixes** — ✅ on every spec line, but
  2 Important and 9 Minor. It praised the coordinate layer (binary-search interpolation inside the
  data, bar-spacing extrapolation past *both* ends, clean `null` degradation for business-day
  times), bitmap-space stroking with explicit pixel ratios, the two-named-functions unit boundary,
  the `commitDraft` re-entrancy ordering, and `setPointerCapture` on the drag press.
- **Both ⚠️ resolved by me:**
  - *Authorship split between the two passes* — confirmed with `git diff --numstat 7be6ce0..cf827ca`:
    **+28/−6 across exactly 2 files** (`drawings.js`, `main.js`), no new modules. Matches the
    implementer's account.
  - *Does `detachPrimitive` schedule a repaint in v5.3.0?* Not provable from the diff; the evidence
    is the live Delete check, which worked. Accepted, and the reviewer's Minor 5 (detach being
    asymmetric with the distrusted `attach`) is deferred so the final review can weigh it.
- `Task 7: fix round 1/5 dispatched — 2 Important: (a) DrawingStore.load and commit adopt results`
  `after an await with no generation guard, so two quick timeframe clicks leave the previous`
  `instrument's primitives attached and painted — the exact Review Focus 3 invariant; (b) place()`
  `silently cannot build the 3-anchor shapes its own anchors(kind) API advertises to Task 8.`
- **Ruling 20 — two extra items folded into this round, deliberately.**
  1. **The repaint fix does not reach Task 8's transient `Measure`.** It lives in
     `DrawingStore._attach`, and `store.draft()` requires the kind to be in `KINDS` — which
     `measure` must never be, since the DB CHECK rejects it. So `Measure` would attach directly
     and render **invisible**, which is precisely the bug that cost this task a second pass, lying
     in wait for the next one. Moving `requestUpdate()` into `base.js`'s `attached()` is one line
     and is safe (the primitive is on the series' list before `attached` runs). Fixing it now is
     far cheaper than Task 8 rediscovering it through a browser session.
  2. **The regression guard for that same bug (reviewer's Minor 6).** Nothing pins `requestUpdate`
     or `secToMs`, so a refactor can delete the repaint call, keep the suite green, and make every
     drawing vanish after a symbol switch — invisible to pytest by construction. It guards the
     exact lines being edited, so it belongs in this round rather than the final wave.
  — Neither triggers or extends the loop; both sit on code already open. — If wrong: a slightly
  wider fix diff, and one assertion that outlives its reason.
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 7: minor (deferred): HLine.hitTest is unbounded in x, so a press on the right price-scale`
    `strip within 6px of a level selects the line, takes pointer capture, suppresses the axis-scale`
    `gesture and a drag writes a POST.`
  - `Task 7: minor (deferred): the unconditional blur on a drawing press can fire #symbol's change`
    `handler mid-gesture, reloading the chart and detaching the primitive being dragged (traced as`
    `harmless, but only by accident).`
  - `Task 7: minor (deferred): discard/detachAll detach without requesting a repaint, asymmetric`
    `with _attach, which explicitly distrusts the same guarantee for attach.`
  - `Task 7: minor (deferred): idle pointermove calls barGrid -> series.data(), materialising all`
    `500 bars on every mouse move, before checking whether a draft or drag exists.`
  - `Task 7: minor (deferred): pointercancel ends a drag without cancelDraft(); a second`
    `pointerdown mid-drag overwrites drag and loses the first gesture's before-snapshot.`
  - `Task 7: minor (deferred): arming a tool disables pan/zoom for the whole selection rather than`
    `the gesture, contradicting its own comment.`
  - `Task 7: minor (deferred): main.js absorbed a 140-line pointer state machine; lifting`
    `attachDrawTools into drawtools.js before Task 9 would cost one import.`
  - `Task 7: minor (deferred): update(id) resolves against the live map rather than taking the`
    `primitive, so a stale id can address a different drawing; byId linear-scans.`
  - `Task 7: minor (deferred): segments(px) does not receive pane size, so edge-extending shapes`
    `must override hitTest wholesale; handles(px) is index-aligned with points, so Rect gets two`
    `draggable corners rather than four.`
- Fix round returned **DONE** at `ca55c92` (4 files, +74/−32). 14 focused; full suite **388 passed,
  4 deselected** — baseline held.
- **The overlapping-load fix was verified with a negative control**, which is the standard I want
  on a race: seeded one hline per timeframe (1D→id 11, 4H→id 12, 1H→id 13), clicked `1h` then `4h`
  back to back, and confirmed the loads were genuinely concurrent (`state.tf` already `4H` while
  `store.tf` was still `1D`). **Guard removed → `attached:[{id:12},{id:13}]`, both instruments at
  once — the finding reproduced exactly. Guard restored → `attached:[{id:12}]`.** The new
  regression guards were **mutation-tested** too: dropping the `requestUpdate()` call and dropping
  a `_gen` guard each fail the suite, so they pin call sites rather than names.
- **Ruling 21 — I was wrong, and the implementer was right to say so.** I told it the generation
  mechanism would "subsume" its self-reported add-POST/drag race. It does not: `_gen` changes only
  on a *load*, while that race is a drag released while that drawing's own add-POST is in flight,
  with no load involved — so neither guard sees it and `endDrag`'s `id == null` bail still drops
  that one update. It left the race open as instructed rather than quietly papering over it, which
  is the right call. **Recorded as a deferred minor, not silently closed:**
  - `Task 7: minor (deferred): a drag released while that drawing's own add-POST is in flight is`
    `not persisted (endDrag bails on id == null). Window is one POST round trip, so reachable`
    `mainly on a slow link. Fix is ~3 lines: snapshot points before the POST in commit(), and`
    `await update(p.id) after re-keying if they differ.`
  — If wrong: a narrow lost-drag on a slow connection, now documented rather than hidden.
- One deliberate behaviour change to weigh at re-review: a press whose pixel cannot be converted
  to `{ts, price}` now places nothing, where before it committed the draft at the last preview
  position.
- `Task 7: fix round 1/5 (4 addressed, 0 open — overlapping-load generation guard; arity-generic`
  `place(); requestUpdate moved into base attached(); regression guards; commits cf827ca..ca55c92)`
- Scoped re-review (sonnet): **all findings addressed, no new Critical/Important breakage.** It
  went further than asked and checked the *other* post-await paths — `update`, `remove` and
  `clear` never insert into `items`, so no stale completion can attach to the new instrument. It
  also confirmed the guards pin call sites, not names: the `requestUpdate` assertion slices the
  text between `attached({` and `detached()` so a comment cannot satisfy it, and
  `count("this._gen !== mine") == 2` fails if either guard is dropped. It judged the off-scale
  press change an improvement.
- Two new deferred minors from the fix diff, plus one out-of-scope observation:
  - `Task 7: minor (deferred): the secToMs assertion is name-presence only, so a reintroduced bare`
    `*1000 would still pass.`
  - `Task 7: minor (deferred): commit()'s stale-generation path calls discard(p) on a primitive`
    `detachAll already detached, so detachPrimitive runs twice. Pre-existing on the commit-failure`
    `path too; unconfirmed whether v5.3.0 tolerates it.`
  - `Task 7: minor (deferred): a draft still in progress is not cancelled when store.load swaps`
    `instruments; the _gen guard in commit makes it harmless on the store side.`

**Task 7: complete (commits aa5ef85..ca55c92, review clean after 1 fix round, 12 minors deferred)**

Suite **388 passed, 4 deselected**. Drawing, persistence and symbol-scoping all verified in a
browser, the race with a negative control.

### Task 8 — ray, rectangle, fib, text, measure

- BASE `ca55c92`. Implementer (sonnet) — the base class is settled and the Task 7 reviewer
  confirmed all five can be written **without modifying `base.js`**, so this extends rather than
  designs.
- Carried: the `render`/`segments`/`handles`/`hitTest` override pattern that `HLine` demonstrates;
  the two seams the reviewer flagged (`segments(px)` gets no pane size, so edge-extending shapes
  override `hitTest` wholesale as `HLine` does; `handles(px)` is index-aligned with `points`, so
  `Rect` gets two draggable corners not four); `requestUpdate()` now living in `base.attached()`
  so a directly-attached `Measure` repaints without going through `KINDS`; the exact fib levels;
  and the standing ban on the word `measure` inside `drawings.js`.
- Implementer returned DONE_WITH_CONCERNS at `87fca03` (10 files, +377/−8). RED `6 failed,
  14 passed` (404 on the five new `primitives/*.js`; `0.236` absent from `fib.js`) → GREEN
  20 passed; full suite **394 passed, 4 deselected** (388 + 6).
- Browser, all five checks: five tools drawn and rendered; ray/rect/fib/text survived a hard
  reload and `measure` did not; `measure` read `+140.99 (+134.79%) 145 bars` and vanished on the
  next click; `/api/drawings` listed exactly the four storable kinds with the text row carrying
  `{"text":"support zone"}` and **no measure row**; console clean. Test rows cleared.
- **I verified the three hard constraints myself:** `base.js` untouched, `dashboard.html`
  untouched, and **zero** occurrences of the string `measure` in `drawings.js`.
- **Ruling 22 — the `main.js` edit is accepted, though the brief's file list omitted it.** `text`
  needs its string prompted before drafting, and `measure` must attach directly to the series
  because it can never be in `KINDS`. Neither tool can exist without touching the placement path,
  so the brief's file list was incomplete rather than the edit being scope creep. — If wrong: a
  wider diff than the brief implied, in a file every later task touches anyway.
- **Ruling 23 — the fib orientation choice stands.** The plan never specified it; the implementer
  put `0` on anchor B and `1` on anchor A, which matches TradingView's own convention for a
  retracement drawn from the first click to the second. — If wrong: levels appear mirrored and
  one constant flips.
- **Ruling 24 — the brief's "16 tests" and "six rows" are stale and that is my error, not a
  defect.** The real figures are 20 tests and four stored rows, because this task adds four
  storable kinds rather than exercising all six. — If wrong: nothing; the numbers were
  illustrative.
- Flagged to the reviewer rather than pre-judged: the implementer **did not exercise dragging**
  the four new storable tools, relying on inheritance from the base handles. `Ray` overrides
  `hitTest` wholesale and `Rect` carries the two-corner limitation, so those are the two where
  drag is least obviously inherited.
- Task reviewer (sonnet): **✅ spec compliant, Approved**, no Critical and no Important. It
  verified `Ray`'s edge-clip is a correct parametric `t = min(tx, ty)` with guards for `dx == 0`,
  `dy == 0` and both-zero, and that hit-testing reuses the same geometry so the grabbable region
  matches what is drawn; that `Rect` handles inverted drags via `min`/`abs`; that `Fib` has no
  division so a zero-height range merely stacks levels; and that `TextNote.ask()` returns null on
  cancel *and* on whitespace-only input without orphaning anything. It judged the `measure`
  lifecycle leak-safe: a finished ruler is held and dropped on the next press or tool change, an
  in-progress draft is released through `cancelDraft`, and `commitDraft` assigns after
  `toolbar.set('cursor')` so a re-entrant `setTool` cannot drop it early.
- **Both ⚠️ resolved by me:** `main.js` contains no `/1000` or `/ 1000` (and the committed test
  asserting that still exists); `base.js:184` sets `this._ctx = { chart, series }`, so
  `measure.js`'s `this._ctx.chart.timeScale()` is valid.
- Deferred minors (do **not** enter the loop; final review triages):
  - `Task 8: minor (deferred): Fib.hitTest is byte-for-byte what base.js already does with the`
    `overridden segments() — dead duplication, deletable.`
  - `Task 8: minor (deferred): place() hard-codes tool === 'text' and imports TextNote/Measure`
    `into main.js; a static Cls.prepare?.() hook would scale better.`
  - `Task 8: minor (deferred): a finished measure survives a symbol/timeframe switch until the`
    `next press, drawn at stale anchors. Calling dropRuler() in loadChart would close it.`
  - `Task 8: minor (deferred): the measure label sits at y-16 and clips at the pane top.`
  - `Task 8: minor (deferred): Rect's interior is not grabbable, only its border.`
  - `Task 8: minor (deferred): the new fib test's "0.5" substring assertion is weak and does not`
    `assert 0 or 1.`
  - `Task 8: minor (deferred): dragging Ray, Rect and Text was never browser-exercised. The`
    `reviewer read the code and found no defect. **Action for final verification: one manual drag`
    `per tool before the whole-branch review.**`
  - `Task 8: minor (deferred): text.js _box uses FONT_PX in media pixels while render scales the`
    `font by vr, so the hit box is slightly wrong on HiDPI.`

**Task 8: complete (commits ca55c92..87fca03, review clean, 8 minors deferred)**

Suite **394 passed, 4 deselected**. All seven rail tools work; four persist, `measure` never does.

### Task 9 — read-only degradation, keyboard shortcuts, style picker

- BASE `87fca03`. Implementer (sonnet).
- Carried from Task 8's reviewer, which mapped the integration points precisely: `canWrite`
  gating belongs at the top of `place()` **but must exempt `measure`**, which never writes;
  the `drag` and `Delete` handlers need the same gate; `toolbar.set()` is already the single
  entry point so shortcuts need no restructuring; and the style picker needs nothing new —
  `store.draft(kind, pts, style)` already works (the text path uses it) and
  `store.update(id, points, style)` already accepts style.
- Implementer returned **DONE** at `29ae49c` (5 files, +152/−13). RED `2 failed, 20 passed` →
  GREEN 22 passed; full suite **396 passed, 4 deselected** (394 + 2).
- **Read-only verified to the right standard** — not "the write is refused" but **"no write is
  attempted"**: the page's resource entries showed only GETs, no POST and not even a 403. Saved
  drawings still loaded and rendered, the rail was dimmed with the explanatory title while
  `cursor` and `measure` stayed enabled, gestures and `Delete` did nothing, `measure` still
  worked, and the console was clean including unhandled rejections. Writes-on was checked too:
  a style change survived a reload, `Escape` cancelled a half-placed trendline **with no POST**,
  `Delete` removed the row.
- **I verified the housekeeping claims myself:** `config.yaml`'s `write_token` restored to its
  original value, **zero** leftover rows in `drawings`, the 21 seeded signals intact, tree clean.
- **Ruling 25 — the `DrawingStore.update` change is accepted, and it fixed two real bugs.** The
  brief did not call for it, but the server replaces `style` wholesale, so changing a colour
  **dropped a text note's string**; a first attempt also lost the colour when two clicks landed
  quickly. It now sends the merged style, applies locally at once, and rolls back on failure.
  Both bugs surfaced in the browser run, not in review — more evidence for the browser step. The
  merge/rollback logic is the one place this task touches persistence, so I flagged it to the
  reviewer for close scrutiny rather than accepting it on the implementer's word. — If wrong:
  optimistic local state could diverge from the table on a failed write.
- **Ruling 26 — the brief's "18 tests" is stale, my error again.** The file already held 20 and
  now holds 22. Third occurrence of this drift; the plan's expected-count lines were written
  before the tests existed and were never load-bearing. — If wrong: nothing.
- Task reviewer (sonnet): verdict read **"Approved (with the optional fix noted)"**, but it
  labelled two findings **Important**. It praised the gating as complete and concentrated at the
  store (so a missed UI gate cannot produce a refused request), confirmed `measure` is exempted
  deliberately via an explicit `ALWAYS` set and an explicit test rather than by accident, and
  confirmed `state.cfg = {}` means a failed `/api/config` degrades to **read-only** rather than
  open — the safe direction.
- **Ruling 27 — I ran the fix loop despite the "Approved" wording.** `fix-loop.md` triggers on any
  Critical or Important finding; a softened verdict does not lower a severity the reviewer itself
  assigned, and "close enough" is the first rationalisation the skill warns about. Both findings
  are the same desync class and one change closes both. — If wrong: one extra fix round on a
  narrow single-user edge.
- `Task 9: fix round 1/5 dispatched — 2 Important: (a) the rollback guard p.style === body.style`
  `leaves a desync when two overlapping style updates BOTH fail, showing a colour on canvas that`
  `was never persisted; (b) out-of-order arrival lets an earlier POST's subset overwrite a later`
  `POST's superset, silently reverting a width on reload. Both close with per-drawing`
  `serialisation of style POSTs — a stronger invariant than reconciling after the fact.`
- **Ruling 28 — one Minor bundled, because it guards this task's whole point.** The read-only
  assertions were `"canWrite" in tb` and `"Delete" in main`, which **would pass with the logic
  inert**. For a gate protecting a public deployment that is too weak, and it is adjacent to the
  code already open. Added: the exact disabled-button title text, and `readOnly` actually guarding
  `add`. — If wrong: two assertions that outlive their reason.
- **⚠️ resolved by me:** the committed no-`measure`-in-`drawings.js` and no-`/1000`-in-`main.js`
  tests do exist — I verified both directly earlier (zero occurrences of `measure` in
  `drawings.js`; `main.js` free of `/1000` with the asserting test present).
- Deferred minors:
  - `Task 9: minor (deferred): the picker allows a second click during the await (it is what`
    `exposes the overlap; the serialisation makes it safe).`
  - `Task 9: minor (deferred): Escape is slightly broader than "cancel draft" — it also`
    `deselects. Deliberate and documented.`
  - `Task 9: minor (deferred): the style picker could live in its own module like toolbar.js.`
- `Task 9: fix round 1/5 (3 addressed, 0 open — overlapping-failure rollback desync; out-of-order`
  `arrival dropping a newer style key; read-only assertions that would pass with the logic inert;`
  `commits 29ae49c..c889bf0)`
- The fix used **deliberate failure injection**, which is the standard I wanted: colour and width
  fired together via `Promise.all`, both then forced to 403 with a wrong token — canvas rolled
  back to the confirmed style and still matched the table.
- Scoped re-review (sonnet): **all findings addressed, no new Critical/Important breakage.** It
  checked the specific failure mode I asked about — whether one rejected link poisons the chain —
  and confirmed `p._chain = next.catch(() => {})` is always fulfilled, so a failed write never
  blocks later ones while the caller still receives the rejection. It also confirmed no `_chain`
  leak (one settled promise per drawing, GC'd with the primitive), no deadlock in `remove`, and
  that `if (this.readOnly) return false;` remains the **first** statement so a read-only viewer
  touches neither `_pending` nor `_chain`.
- `Task 9: minor (deferred): remove waits on the chain but does not extend it, so an update`
  `called while a remove is in flight can POST against a row being deleted and call`
  `requestUpdate() on a discarded primitive.`
- `Task 9: minor (deferred): the _chain assertion is a name check only; behaviour is covered by`
  `the browser failure injection rather than by a test.`

**Task 9: complete (commits 87fca03..c889bf0, review clean after 1 fix round, 5 minors deferred)**

Suite **396 passed, 4 deselected**.

### Task 10 — migrate `dashboard.html` to v5, and document

- BASE `c889bf0`. Implementer (sonnet). Final task; separable by design.
- Carries: the dashboard is **live on a GCP VM and in daily use**, so this is the one task where a
  regression reaches a running deployment; the repo's own `CLAUDE.md` requires updating
  `Claude_HANDOFF.md` at the end of any session doing real work; and the 29 deferred minors stay
  deferred — the final whole-branch review triages them, not this task.
- Implementer returned DONE_WITH_CONCERNS at `b288f11`. RED `1 failed, 3 passed` on the version
  assertion → GREEN 18 dashboard tests; full suite **396 passed, 4 deselected**. Browser on the
  **dashboard**: candles, 5 engine trendlines and 17 signal markers rendered, console clean;
  `/chart` still loads. **I verified the migration myself:** `dashboard.html` contains none of
  `addCandlestickSeries`, `addLineSeries` or `addHistogramSeries`, and pins `@5.3.0`.
- **Ruling 29 — the "17 signals vs 21" discrepancy was my error, not the implementer's.** I told
  it the journal holds 21; it observed 17. Both are right: 21 are stored, the dashboard requests
  `bars=300`, and exactly **17 fall inside that window** (measured). It was correct to query it.
  — If wrong: nothing; arithmetic.
- Task reviewer (sonnet): **✅ spec compliant, Approved**, 2 Important, 2 Minor. It confirmed the
  markers handle is created once at module scope and reused on **both** the success and error
  paths, that `chart.removeSeries` remains valid in v5, and that the equity series' integer
  pseudo-times (`time: i + 1`) are the same representation as v4 and legal in v5 — **which means
  the synthetic injection exercised exactly the code path real data would**, narrowing that gap.
- `Task 10: fix round 1/5 dispatched — 2 Important: (a) the dashboard tests guard only`
  `"addCandlestickSeries", so a regression reintroducing addLineSeries (the two highest-risk call`
  `sites) or setMarkers would pass green — my hand grep must become a permanent assertion;`
  `(b) the handoff states the synthetic-equity fact without recording the owed live check.`
- **Ruling 30 — one Minor bundled.** `Claude_HANDOFF.md`'s "Quick run commands" still said
  "317 pass, 3 live skipped" against an actual 396. The reviewer called it borderline; I called it
  in scope, because this task owns the handoff and a wrong number in the project's resume document
  actively misleads the next session. — If wrong: a doc line changed outside the strict finding.
- `Task 10: minor (deferred): the handoff's Pi/GCP deploy notes do not repeat the dashboard v5`
  `hard-refresh requirement; the new session entry covers it.`
- **Ruling 31 — my arithmetic was wrong and the implementer corrected it.** I told it the
  unfiltered run shows "4 fewer passes and 3 skips". One of the four `live`-marked tests passes
  when network is available, so unfiltered is **397 passed, 3 skipped** while `-m "not live"` is
  **396 passed, 4 deselected**. I measured both directly afterwards and the handoff now records
  them exactly. — If wrong: a false baseline in the project's resume document would send a future
  session hunting a regression that does not exist. Caught before it shipped.
- `Task 10: fix round 1/5 (3 addressed, 0 open — v4-helper assertion widened and`
  `createSeriesMarkers required; owed live equity check recorded under Next steps; stale 317 count`
  `corrected; commits b288f11..9df2a29)`
- Scoped re-review (sonnet): **all findings addressed, no new Critical/Important breakage.** It
  grepped to confirm `dashboard.html`'s only `createSeriesMarkers` occurrence is live code at
  line 158 and that no v4 helper name survives anywhere, and judged the page body the right
  assertion surface since the dashboard is a single self-contained HTML file.
- `Task 10: minor (deferred): the positive createSeriesMarkers assertion is a bare substring, so`
  `a comment would satisfy it, and raw series.setMarkers( is not excluded.`

**Task 10: complete (commits c889bf0..9df2a29, review clean after 1 fix round, 2 minors deferred)**

---

## ALL TEN TASKS COMPLETE

Suite **396 passed, 4 deselected** (`-m "not live"`); **397 passed, 3 skipped** unfiltered.
Branch `worktree-tradingview-chart`, merge base `fa5d7c0`.

Next: the whole-branch review over `fa5d7c0..HEAD` on the most capable model, pointed at the
deferred-minor list below for triage; then one fix wave if it returns findings; then the ruling
roll-up and `finishing-a-development-branch`.

