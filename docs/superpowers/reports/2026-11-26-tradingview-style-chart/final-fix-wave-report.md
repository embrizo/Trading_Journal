# Final fix wave — report

**Branch:** `worktree-tradingview-chart` · **Base at start:** `9df2a29` · **HEAD now:** `3e5fabc`
**Merge base:** `fa5d7c0`
**Suite:** 396 passed / 4 deselected → **399 passed / 4 deselected** (`-m "not live"`);
unfiltered 397 passed / 3 skipped → **400 passed / 3 skipped**. No previously passing test fails.

## Commits

| SHA | Subject |
|---|---|
| `911d589` | fix(web): canonicalise tf at the API edge; 400 not 500 for an unknown bar |
| `16de926` | fix(chart): pin the RSI pane, bound the level hit region, guard a stale load |
| `c102065` | test(chart): pin the real read-only path, the priceDecimals mirror, the RSI-SMA offset |
| `d79c8dd` | fix(dashboard): share the price-decimals rule; revert a formatting regression; docs |
| `3e5fabc` | docs(handoff): record the fix wave, the corrected counts and the pane-scale trap |

Everything below was done. **One item deviates from the brief's wording** (I1's "round-trips each
known bar from both cases") for a reason given under I1; nothing was skipped.

---

## I1 + I2 — `canon_tf()` at the API edge  (`911d589`)

**What changed.** `src/break_signal/config.py` gained `canon_tf(bar) -> str | None` beside
`bar_seconds`, which now delegates to it and still raises `ValueError` on an unknown bar.
`web.py` applies it at all three edges: `api_chart` (reject), and `api_drawings` +
`_make_drawings_handler` through a shared `_canon_or_raw()`. `main.js` matches a URL `tf`
case-insensitively against the rail's own `TFS` values and falls back to the default.

**The one deliberate deviation — minute bars are NOT case-folded.** The brief asked for a
round-trip "from both cases" for every known bar. That cannot coexist with the required
`?tf=1M → 400`: OKX spells minute bars lower-case (`15m`) and **monthly** bars upper-case
(`1M`, `3M`), and `_BAR_SECONDS` covers the former and not the latter. A blanket fold would make
`canon_tf("1M") == "1m"` and chart a *monthly* request as **one-minute data** — silently wrong,
and it would have made `/api/chart?tf=1M` a 200 rather than the 400 the brief demands. So
`canon_tf` folds case for H/D/W (no collision possible there) and requires the lower-case `m`;
`1M`, `3M` and `15M` are unknown → 400. The test asserts exactly this, and the code comment says
why.

**Rejection vs pass-through.** `/api/chart` 400s on an unknown bar (it must call `bar_seconds`).
The drawings handlers canonicalise what they know and pass anything else through unchanged — the
table accepts any text, so a row stored under an exotic timeframe must stay reachable, and there
is no 500 risk there.

**Negative control** (`canon_tf` stubbed to a bare `.strip()`, script in the scratchpad):

```
guard removed: 1M -> 500            ValueError: Unknown OKX bar '1M'
guard removed: bogus -> 500         ValueError: Unknown OKX bar 'bogus'
guard removed: 1D -> 200
guard removed: GET tf= 1h -> 1 drawings
guard removed: GET tf= 1H -> 0 drawings     <- the split, reproduced exactly
```

**After, against the running server:**

```
1D    -> 200
1h    -> 200
1M    -> 400 {"symbol": "SOL-USDT-SWAP", "tf": "1M", "error": "unknown timeframe '1M' — try 1H, 4H or 1D"}
bogus -> 400 {"symbol": "SOL-USDT-SWAP", "tf": "bogus", "error": "unknown timeframe 'bogus' — try 1H, 4H or 1D"}
```

**Tests added** (3): `test_canon_tf_round_trips_known_bars_and_rejects_the_rest`,
`test_api_chart_rejects_an_unknown_timeframe_with_400_not_500` (also asserts `?tf=1d` → 200 with
`tf == "1D"`), and `test_timeframe_is_stored_canonical_so_one_spelling_cannot_split_the_key`
(POST `tf="1h"` readable at `1h`, `1H` and through `Tools.drawings(symbol, "1H")`, plus an
unknown `2W` still addressing its own rows).

**Migration: none written, and none needed.** The dev `drawings` table holds **0 rows**
(`SELECT COUNT(*) FROM drawings` → 0, `SELECT DISTINCT symbol, tf` → empty). The GCP VM runs a
build with no `/chart`, so it has no drawings either. **If any deployment does turn out to hold
rows under a non-canonical `tf`, they become invisible** — the fix is a one-line
`UPDATE drawings SET tf='1H' WHERE tf='1h'` per spelling.

---

## I3 — RSI pane pinned 0-100  (`16de926`)

`autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } })` on the RSI series
in `panes.js`. `rsiMa` shares the scale and its data lies inside 0-100, so the union is 0-100.

**Negative control in the browser**, on synthetic RSI confined to 42-58 (the quiet-market case the
real 500-bar window does not produce — it spans 14.6-86.4):

| | y(30) | y(70) | pane height | guides on screen |
|---|---|---|---|---|
| with the provider | 102.1 | 60.8 | 149 | **yes** |
| provider removed | 210.6 | **-47.7** | 149 | **no — both off-screen** |

## Minor 21 — the volume pane's stray `100.00`

**Confirmed present** before the fix (zoomed screenshot of the volume pane's right edge:
`100.00` / `0.00`).

**The obvious fix is a trap and is recorded as such.** `chart.priceScale('right', paneIndex)
.applyOptions({ visible: false })` reports `visible: false` afterwards, changes nothing while the
page is live, and **at construction time throws `Uncaught Error: Value is null` and blanks the
entire chart**. I reverted it. (Written into `Claude_HANDOFF.md` so nobody retries it.)

**What shipped instead:** volume and its MA moved from the named overlay scale `'volume'` onto the
volume pane's own `'right'` scale. They still share one scale, so Ruling 17's reason stands, and
the axis now reads real volume (`8M / 6M / 4M / 2M` on SOL, `500K` on BTC) instead of a stray
0-100. Verified in the browser; chart renders in full, console clean.

---

## I4 — `HLine.hitTest` no longer hijacks the price axis  (`16de926`)

Copied `Ray`'s idiom: `this._size = scope.mediaSize` in `render()`, and `hitTest` returns false
for `x > this._size.width`.

**Measured live.** The price pane's media width is **420** while `#chart` is **484** wide — so
viewport x 468-532 *is* the price axis, rendered inside the container, exactly as the reviewer
said.

| probe | result |
|---|---|
| `hitTest(455, levelY)` — on the axis, with the bound | **false** |
| `hitTest(455, levelY)` — `_size` nulled (negative control) | **true** (the bug) |
| `hitTest(250, levelY)` — in the pane | **true** (still grabbable where drawn) |

**The real gesture:** a press-drag down the price axis at the level's exact y rescaled the axis
(visible range 262.56…-49.27 → 340.85…-197.30), left `store.selected` **null**, and left every
drawing's anchors byte-identical — so no POST.

## I5 — `loadChart` staleness guard  (`16de926`)

A module-level `loadGen` counter; `const mine = ++loadGen` on entry and `if (mine !== loadGen)
return;` immediately after the `await`, plus the same line at the top of the `catch`.

**Verified both ways**, with the `tf=1H` response artificially delayed 2.5 s so the two loads
genuinely overlap, then `1h` and `4h` clicked back to back:

| | header | state.tf | candles actually are | store.tf | agree |
|---|---|---|---|---|---|
| **with the guard** | `… · 4H · BINANCE` | `4H` | **4H** (14400 s step) | `4H` | **yes** |
| **guard line deleted** | `… · 4H · BINANCE` | `4H` | **1H** (3600 s step) | **`1H`** | **no** |

The negative control reproduces the durable half of the finding too: `store.tf` was left on `1H`,
so a trendline drawn in that window would have persisted 1h-derived anchors against `tf='4H'`.
`main.js` was restored from a backup and the tree is clean.

## I6 — the read-only gate  (`c102065`)

`DrawingStore.clear()` gained `if (this.readOnly) return false;` as its **first** statement (and
its `!symbol || !tf` early return now also returns `false`, matching its siblings). The test's
generic loop covers `add`/`update`/`remove`/**`clear`**, and `commit` — the live creation path,
whose guard reads `{ this.discard(p); return false; }` — is asserted separately with its own
comment saying why the loop could not have covered it.

**Mutation-tested:** dropping `clear()`'s guard →
`FAILED tests/test_chart_page.py::test_read_only_mode_is_declared_to_the_page`.

## I7 — the `priceDecimals` mirror  (`c102065`)

`assert "0.001" in fmt` replaced with the three structural literals of the served source:

```
Math.floor(Math.log10(price))
price >= 0.001 && price < 1 ? 3 : 4
Math.max(2, Math.min(12, digits - exp))
```

**Mutation-tested:** flipping `? 3 : 4` to `? 4 : 3` →
`FAILED tests/test_chart_page.py::test_served_modules_keep_the_v5_and_units_contract`. Under the
old assertion that mutation shipped green.

---

## I8 + the rest of the browser pass

Driven in the Browser pane against `python -m break_signal -c config.yaml` (`PYTHONPATH=src`) on
`SOL-USDT-SWAP` / `BTC-USDT-SWAP`, viewport at 1:1 so pointer coordinates are exact. Real
`pointerdown`/`move`/`up` gestures, not synthesised events.

**Two environment workarounds, neither a code change.** The pane refuses `window.prompt()`, so
(a) the write token was put into `localStorage` through `api.tokenStore.set(...)` instead of the
page's prompt, and (b) `window.prompt` was stubbed to return a string so `TextNote.ask()` could
run its real creation path.

### I8 — the three owed drags, each individually

| tool | created | after the drag | shift | stored == on-screen | survives reload |
|---|---|---|---|---|---|
| **Ray** (id 23) | `(1763251200000, 245.553)` `(1773705600000, 146.335)` | `(1766361600000, 160.509)` `(1776816000000, 61.291)` | **+36 d, -85.04** on *both* anchors | yes | **yes, exact** |
| **Rect** (id 24) | `(1760140800000, 302.248)` `(1767398400000, 160.509)` | `(1762214400000, 217.205)` `(1769472000000, 75.465)` | **+24 d, -85.04** on *both* | yes | **yes, exact** |
| **Text** (id 25) | `(1778976000000, 259.727)` | `(1782086400000, 174.683)` | **+36 d, -85.04** | yes | **yes, exact** |

- **Ray** — moved as a whole (`hitHandle == -1` → `moveBy`), despite overriding `hitTest`
  wholesale. Grabbed on the body between the anchors.
- **Rect** — grabbed on its **top edge** (its interior is not grabbable; that is a deferred minor
  explicitly out of scope). Both corners shifted by the same delta, so the two-handle layout did
  not distort it.
- **Text** — grabbed inside its text box, 16 px from the anchor so it was a body drag.
  `style.text` (`"drag test"`) survived the update: the style-merge fix from Task 9 holds.

After a hard reload all three re-rendered at exactly the dragged anchors and
`live === stored` for points *and* style.

### The other browser checks

| check | result |
|---|---|
| **I3** — guides visible with RSI mid-range | **pass**, with the negative control tabulated above. Visually confirmed on SOL (RSI 32.31) and BTC (27.67): 70/50/30 all on screen. |
| **I4** — a press on the price axis rescales instead of grabbing a level | **pass**: axis rescaled, nothing selected, no anchor changed, no POST. Negative control reproduces the grab. |
| **I5** — two quick timeframe clicks leave header and candles agreeing | **pass**: header / button / `state.tf` / candle step / `store.tf` / URL all `4H`. Without the guard: header `4H`, candles `1H`. |
| **item 8** — a ruler does not survive a symbol switch | **pass**: a finished ruler reading `-170.09 (-62.10%) 133 bars` was on screen with exactly **1** Measure attached; after switching to `BTC-USDT-SWAP`, **0** primitives attached and the ruler is gone from the canvas. |
| **item 4** — CDN diagnostics | **pass**: with `window.LightweightCharts` nulled, `boot()` returns early and `#status` reads `charting library did not load — check the network or the CDN`; the `.catch` renders `chart failed to start: <message>`. |
| **dashboard still renders after `precisionFor`** | **pass**: 300 candles, 6 engine trendlines, markers handle live, watchlist / stats / equity panels, console clean. Axis decimals unchanged for SOL. |
| **console** | clean on a fresh tab for `/chart` and for `/` (`No console logs`). |

**Cleanup:** all four test drawings cleared — `drawings` table back to **0 rows** across both
symbols and all three timeframes; the 21 seeded SOL signals intact; 0 trades; the server stopped;
`config.yaml` untouched; `git status` clean.

---

## The eleven cheap items

1. **`tools.py:126`** — done (`d79c8dd`). Reverted to the merge-base two-line layout; diff is
   exactly `-1 / +2` on that one statement.
2. **`tests/test_chart_api.py` RSI-SMA offset** — done (`c102065`). Now asserts
   `rsi_times.index(rsi_sma14[0].time) == 13`, the exact length (`len(rsi14) - 13`) and the full
   time alignment (`rsi_sma14 times == rsi14 times[13:]`). **Mutation-tested twice**: narrowing
   the SMA window to 13, and shifting it one bar later, each fail the test; restoring passes.
3. **`main.js` `drawLines` try/catch** — done (`16de926`), symmetric with `loadDrawings`. The
   message is held in a local and surfaced through the later `setStatus(warn, !!warn)`, because
   the unconditional `setStatus('')` below would otherwise have wiped it.
4. **CDN failure diagnostics** — done (`16de926`): a `window.LightweightCharts` presence check at
   the top of `boot()` and `boot().catch(...)`. Both verified live.
5. **Idle `pointermove`** — done (`16de926`): `if (!draft && !drag) return;` now precedes `at(e)`
   and `store.pointAt`, so the O(bars) `series.data()` copy no longer runs on every mouse move.
6. **`discard()` double-detach** — done (`16de926`). `detachAll()` marks each primitive
   `_detached` and `discard()` skips `detachPrimitive` for one already marked. Map and selection
   cleanup stay unconditional, so no caller loses bookkeeping. Implemented as a flag set in both
   places rather than one line in `discard` alone, because the double-detach originates in
   `detachAll` — a check in `discard` with nothing setting the flag would have been inert.
7. **`Fib.hitTest`** — deleted (`16de926`); confirmed byte-for-byte identical to the inherited
   one. `HIT_PX` and `distanceToSegment` dropped from the import, and a comment left saying the
   base handles it.
8. **`dropRuler` on load** — done (`16de926`): exported from `attachDrawTools`, held on
   `state.drawTools`, and called at the **top** of `loadChart` (one call covering the success and
   failure paths, and dropping the stale ruler immediately rather than after the fetch). Verified
   above.
9. **`tests/test_dashboard.py`** — done (`c102065`): `createSeriesMarkers(candles`,
   `candleMarkers.setMarkers(` and `assert "candles.setMarkers(" not in body`.
10. **`Claude_HANDOFF.md` attributions** — done (`d79c8dd`). `main.js` is now credited with the
    pointer state machine, the shortcuts and the style picker; `drawings.js` with the `KINDS`
    registry and `DrawingStore` and explicitly *not* tool state; `toolbar.js` with the rail's
    click-to-select state only.
11. **`README.md` blank line before `## Tests`** — done (`d79c8dd`).

## Controller ruling — dashboard `precisionFor`  (`d79c8dd`)

Ported to the shared piecewise rule, matching `tools.price_decimals` and `format.js` exactly
(including the non-finite / `<= 0` guard; I dropped the old `Math.abs` so all three are literally
the same expression). Verified **in the browser against the running server** — it now returns the
contract table row for row:

```
231.5->2  45.67->3  2.5->4  0.7109->4  0.064->5  0.006416->6
0.00035468->8  0.0000035468->10  1.23e-9->12      0->2  -5->2  NaN->2
```

`0.0000035468` now renders 10 decimals instead of the staircase's 8, so `0.00000355` — the exact
string spec criterion 6 names as the bug — is gone from `/`. The page still renders fully
(300 candles, 6 trendlines, markers, watchlist, stats), console clean, and SOL's axis decimals are
unchanged (3 either way), so there is no visible change for the symbols actually on the VM.

## Explicitly not done

- **Subresource Integrity on the CDN script tags** — out of scope per the brief; the user decides.
- The 46 SHIP-AS-IS deferred minors, the module-extraction refactors, `Rect`'s four handles /
  grabbable interior, a `static prepare()` hook, size bounds on `points`/`style`, removing the
  dead `DrawingStore.add()` — all out of scope and untouched. (`add()` is still dead code, but it
  is now correctly covered by the read-only assertions along with `commit`, which is the live
  path.)

## Residual risks worth a reviewer's eye

1. **`canon_tf`'s minute-bar asymmetry** is the one place I departed from the brief's literal
   wording. If a reviewer disagrees and wants `15M → 15m`, the change is one line — but `1M`/`3M`
   must then still be rejected, or a monthly request charts minute data.
2. **Volume moved from an overlay scale to the pane's `right` scale.** Browser-verified on SOL and
   BTC, but it is a layout change to a pane, not a pure bug fix. The alternative (hiding the empty
   scale) is proven to crash v5.3.0.
3. **`_detached`** is a new field on primitives, set by `detachAll`/`discard`. Nothing re-attaches
   a discarded primitive today (`_adopt` and `draft` always construct fresh), so the flag can never
   wrongly suppress a real attach — but that is the invariant it rests on.
