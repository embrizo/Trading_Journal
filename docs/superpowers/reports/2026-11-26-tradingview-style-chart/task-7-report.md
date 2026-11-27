# Task 7 report — drawing primitives: base, trendline, horizontal line

**Status:** DONE
**Branch:** `worktree-tradingview-chart`
**Commits:** `7be6ce0` (inherited WIP, not mine) + this task's finishing commit.

---

## 1. What I inherited vs what I wrote

A previous implementer was interrupted. Their work is committed as **`7be6ce0`**
("WIP(chart): Task 7 drawing primitives — modules written, main.js wiring incomplete").
They left no report, so I read the code first.

**Inherited from `7be6ce0` (unchanged by me):**

- `primitives/base.js` — `DrawingPrimitive` with the v5 hooks (`paneViews`,
  `updateAllViews`, `attached`, `detached`, `priceAxisViews`), `hitTest`,
  `hitHandle`, `movePoint`, `moveBy`, `toJSON`; the exported helpers
  `pointToPixels`, `pixelsToPoint`, `distanceToSegment`, `strokeSegment`,
  `strokeHandle`, `secToMs`, `HIT_PX = 6`; the bar-grid logical-coordinate
  fallback for anchors past the newest candle.
- `primitives/trendline.js`, `primitives/hline.js`.
- `drawings.js` — `KINDS`, `DrawingStore` (`load`/`add`/`draft`/`commit`/
  `update`/`remove`/`clear`/`detachAll`/`discard`/`select`/`at`/`pointAt`/
  `anchors`, `selected`).
- `toolbar.js` — `attachToolbar(el, {onTool}) -> {active, set}`.
- `chart.html` left rail with `data-tool="cursor|trendline|hline"`.
- `tests/test_chart_page.py` — the brief's two tests, verbatim.
- `main.js` — the pointer/interaction layer `attachDrawTools(el)` and the
  `loadChart`/`boot` wiring.

**Correction to the hand-off brief:** I was told the pointer layer was the
unfinished part because `main.js` "does not reference `subscribeClick`". That
assessment is wrong. `main.js` in `7be6ce0` already contains a complete
`attachDrawTools(el)` built on **DOM pointer events on the `#chart` container**
(`pointerdown`/`pointermove`/`pointerup`/`pointercancel` + a `keydown` for
`Delete`), not on `chart.subscribeClick`. That is a deliberate and better choice:
`subscribeClick` gives no press/release pair, so it cannot express drag, and it
cannot `preventDefault` the chart's own pan. `loadChart` already called
`store.detachAll()` in the try block and in the `catch`, and `loadDrawings(...)`
after `setData`, with the canonical symbol the server resolved. I verified all of
that against the code rather than taking it on trust, and confirmed it live.

**What I wrote (this commit):** three bug fixes found by live browser testing.
No new modules, no reformatting, no behavioural additions. See §2.

---

## 2. What I implemented

### Fix 1 — the second click must place the anchor (`main.js`, `place()`)

`place()` previously committed the draft without consuming the press position:

```js
if (draft) { commitDraft(); return; }
```

The final anchor therefore came from whatever the last `pointermove` had set.
A click-click with little or no mouse travel between the two presses commits a
**degenerate drawing with both anchors on the same spot** — an invisible row in
the table. I reproduced this: row `id 1` was written with
`points[0] === points[1]`.

The press now sets the last anchor before committing.

### Fix 2 — the chart does not repaint on `attachPrimitive` (`drawings.js`)

**This was the most serious defect.** `series.attachPrimitive(p)` does **not**
schedule a frame in Lightweight Charts v5.3.0. On a fresh page load the chart is
still settling (autoSize, `fitContent`), so a repaint happens anyway and the
drawings appear. After a **symbol or timeframe switch**, nothing else is pending
— so the adopted primitives were attached, correctly geometrised, and
**invisible** until the next crosshair move.

I proved it live: after switching BTC → SOL, `store.all()` reported the
trendline attached with correct pixels (`x 111.85 → 321.85`), the canvas showed
nothing, and calling `requestUpdate()` by hand made it appear immediately.

Fixed by a single private `_attach(p)` used by both `_adopt` (stored rows) and
`draft` (new drawings):

```js
_attach(p) { this.series.attachPrimitive(p); p.requestUpdate(); return p; }
```

Task 8's primitives inherit this for free — it is in the store, not per shape.

### Fix 3 — `Delete` was swallowed by the symbol box (`main.js`, `pointerdown`)

The cursor-mode press calls `e.preventDefault()` so the chart does not pan. Per
the Pointer Events spec that also suppresses the compatibility mouse events, and
therefore the **focus change**. So after the user had typed in the symbol box,
clicking a drawing selected it but left the caret in `#symbol` — and the
`keydown` guard (`t.tagName === 'INPUT'`) then correctly ignored `Delete`, which
instead edited the symbol text. `Delete` never worked after using the symbol box.

Verified before the fix (`document.activeElement === "symbol"` with the drawing
selected) and after (`"BODY"`, Delete removes the drawing, symbol text intact).

Explicitly blurring a focused field in the press that calls `preventDefault` is
the fix; one line plus the reason.

---

## 3. Tests and results

### TDD evidence

The brief's Step 1–2 (write failing test, see it fail) were completed by the
previous implementer in `7be6ce0`: the two tests
`test_drawing_modules_implement_the_v5_primitive_contract` and
`test_chart_page_has_the_left_rail` are present verbatim in
`tests/test_chart_page.py` and the modules they assert on were already served.
**I inherited them GREEN** and state so plainly rather than claiming a RED run I
did not perform.

My three fixes are behavioural bugs in browser-only code paths (canvas repaint
scheduling, pointer focus, press-position capture) that the suite's static
module-text assertions cannot express, and the project has no JS test runner and
no Node toolchain (see `CLAUDE.md`: numpy + pytest only). So their evidence is
the live browser verification in §4, each with a before/after observation.

### GREEN runs (both on the final code)

Focused:

```
$ python -m pytest tests/test_chart_page.py -q
..............                                                           [100%]
14 passed in 0.66s
```

Full suite:

```
$ python -m pytest tests/ -q -m "not live"
........................................................................ [ 55%]
........................................................................ [ 74%]
........................................................................ [ 92%]
............................                                             [100%]
388 passed, 4 deselected in 10.64s
```

**388 passed, 4 deselected — exactly the stated baseline.** Nothing previously
passing fails. Output pristine, no warnings.

---

## 4. Browser verification — the full persistence loop

Server: `$env:PYTHONPATH="src"; python -m break_signal -c config.yaml`, fresh tab
at `http://127.0.0.1:8787/chart?symbol=SOL-USDT-SWAP&tf=1D`. All six checks below
were run **on the final code**, in one clean pass, after clearing the table.
`SOL-USDT-SWAP` and `BTC-USDT-SWAP` only — the 21 real SOL 1D signals were on
screen throughout.

One environment note: the Browser pane blocks `window.prompt()`, so `api.js`'s
token prompt throws there. The page reported it correctly and honestly
(`drawing not saved: prompt() is ...`) and the draft was discarded rather than
left on screen — good failure behaviour. I seeded `localStorage.journal_token`
with `web.write_token` from `config.yaml` to proceed, which is what the prompt
would have done.

### ✅ 1. Draw a trendline, hard-refresh — still there

Trendline drawn with the rail tool (click, move, click). Committed as row `id 8`,
toolbar returned to `cursor` by itself. Full page reload: the line is back on the
canvas in the same place, `store.all()` → `[{id: 8, kind: "trendline", px:
[{x:111.85,y:121},{x:292.09,y:71}]}]`. **PASS.**

### ✅ 2. Switch to BTC-USDT-SWAP — gone; switch back to SOL — returns

On BTC: canvas clean (screenshot), `state.symbol === "BTC-USDT-SWAP"`,
`store.all().length === 0`. Back on SOL: the trendline is drawn again
immediately, `[{id: 8, px: [{x:111.85,y:121},{x:292.09,y:71}]}]` — identical
pixels, so the round trip is lossless. **PASS.** (This is the check that failed
before Fix 2: the primitives came back attached but unpainted.)

### ✅ 3. Drag an endpoint past the newest candle — still renders

Dragged the right endpoint into the `rightOffset` blank area. Measured live:

| | |
|---|---|
| anchor `ts` | `1796169600000` ms |
| newest candle `time` | `1795564800` s |
| anchor is past it | `true` |
| `timeScale().timeToCoordinate(ts/1000)` | **`null`** |
| `pointToPixels` result | `x = 417.76` (plot width 420) |

So the direct conversion genuinely returns `null` and the `logicalToCoordinate`
fallback (Review Focus 4) is what renders it. The segment is drawn to the right
edge in the screenshot, with its handle. **PASS.**

The drag wrote **exactly one row update**, not an insert (`rowsAfterDrag: 1`).

### ✅ 4. Select and delete it

Clicked the trendline body → selected (handles painted). `Delete` →
`store.all().length === 0`, `store.selected === null`, gone from the canvas with
no further mouse movement, `#status` empty. **PASS.**

### ✅ 5. `GET /api/drawings` shows what I expect, and no BTC row was written

After check 4, `GET /api/drawings?symbol=SOL-USDT-SWAP&tf=1D` → `{"drawings": []}`
and `...symbol=BTC-USDT-SWAP&tf=1D` → `{"drawings": []}` — as expected, the one
SOL row was the one I had just deleted.

I then drew one trendline + one hline on SOL and checked the server side:

```
GET ?symbol=SOL-USDT-SWAP&tf=1D  → id 9 (trendline), id 10 (hline)
GET ?symbol=BTC-USDT-SWAP&tf=1D  → []
sqlite  select id,symbol,tf,kind from drawings
        (9,  'SOL-USDT-SWAP', '1D', 'trendline')
        (10, 'SOL-USDT-SWAP', '1D', 'hline')
```

The **whole table** — not just the BTC query — held nothing but SOL rows at every
point in the session, across repeated BTC↔SOL switches with drawings on screen.
Review Focus 3 holds. **PASS.**

### ✅ 6. Console clean

`read_console_messages` → **"No console logs."** across page load, drawing,
dragging, symbol switching and deleting. Not one warning or error. **PASS.**

(An earlier read showed one `setPointerCapture` `NotFoundError` — that came from
*my own* synthetic `PointerEvent` probe, which uses a pointerId the browser has
no active pointer for. It is not a page defect; the clean run above was done in a
fresh tab with no synthetic events.)

### Extra: no POST per mouse-move

Instrumented `window.fetch` and counted. A drag of **30 `pointermove` events**
produced **exactly 1 POST**, on release. A real mouse drag likewise: 1 POST.

### Cleanup

Test drawings cleared from the journal DB (`drawings` table empty), browser
viewport reset, server stopped.

---

## 5. Files changed

| File | By whom |
|---|---|
| `src/break_signal/journal/static/chart/primitives/base.js` | `7be6ce0` — untouched by me |
| `src/break_signal/journal/static/chart/primitives/trendline.js` | `7be6ce0` — untouched |
| `src/break_signal/journal/static/chart/primitives/hline.js` | `7be6ce0` — untouched |
| `src/break_signal/journal/static/chart/toolbar.js` | `7be6ce0` — untouched |
| `src/break_signal/journal/static/chart.html` | `7be6ce0` — untouched |
| `tests/test_chart_page.py` | `7be6ce0` — untouched |
| `src/break_signal/journal/static/chart/drawings.js` | **modified by me** — Fix 2 (`_attach`) |
| `src/break_signal/journal/static/chart/main.js` | **modified by me** — Fixes 1 and 3 |

My diff is 3 hunks in 2 files, +26/−6. `dashboard.html` untouched. No lines
reformatted that I did not change.

---

## 6. Self-review

**Completeness** — base class with all v5 hooks, hit-test, drag, `toJSON`;
`Trendline` and `HLine`; store with `load`/`add`/`update`/`remove`/`clear`/
`detachAll`/`selected` and `KINDS`; a three-button rail; the full pointer wiring
(draw / preview / select / handle-drag / body-drag / `Delete`). All present and
all exercised live.

**Correctness**
- `detachAll()` before every load: `DrawingStore.load` calls it first, and
  `loadChart` calls it again in the try *and* in the `catch`. Verified live.
- Logical-coordinate fallback past the last bar: verified with
  `timeToCoordinate === null` and a real pixel from `logicalToCoordinate` (§4.3).
- `msToSec` in, `secToMs` out: `base.js` is the only place either crosses; the
  stored `ts` is milliseconds, matching `signals`/`trades` (confirmed in the rows
  above, e.g. `1796169600000`).
- No bare `/1000` or `/ 1000` in `main.js` — asserted by the existing test, and
  the suite is green.
- No POST per mouse-move — measured, 30 moves → 1 POST.

**Quality for Task 8** — `Ray`, `Rect`, `Fib`, `TextNote` and `Measure` can be
written against `base.js` without touching it: a subclass supplies `render` and,
where the anchor-chain default is wrong, overrides `segments()` / `handles()` —
exactly what `HLine` does for its full-width grab and price-only drag. Hit
testing, dragging, coordinate conversion and repaint-on-attach all live below the
shape. Registering a kind in `KINDS` is the only store change needed.

**Discipline (YAGNI)** — no style picker, no keyboard shortcuts beyond
`Delete`/`Backspace`, no read-only handling (Task 9), no extra tools (Task 8). I
added no feature; I only made the three required behaviours actually work.

**Guard rails** — `drawings.js` does not contain the string `measure` anywhere,
comments included (grep-verified); the note about transient tools lives in
`toolbar.js`. None of the listed deferred minors were touched.

---

## 7. Concerns

1. **(Minor, left unfixed.) Narrow race: drag-before-save.** `endDrag()` bails on
   `d.prim.id == null`. If a user released the second click and pressed again on
   the same drawing *within the add POST's round trip*, that drag would not be
   persisted (it would still be drawn, and reappear in the old place on reload).
   The window is a few milliseconds on localhost and shorter than a human
   press-release-press, so I judged a fix to be gold-plating. If a reviewer wants
   it closed, the shape is: keep the commit promise and `await` it in `endDrag`
   before reading `id`. Recorded here rather than silently.
2. **(Pre-existing, Task 2's `api.js`, out of scope.)** Writes depend on
   `window.prompt()` for the token. Any environment that blocks `prompt` (the
   Claude browser pane does) can never write. The page degrades honestly — the
   error reaches `#status` and the unsaved draft is discarded — but a viewer
   there has no way to supply a token. Worth a non-modal token field some day.
3. **Pane-origin assumption.** `attachDrawTools.at(e)` treats the `#chart`
   container's top-left as the price pane's origin, which holds because the left
   price scale is hidden and `#chart` has no padding. If a later task turns on a
   left price scale, drawings would be offset by its width. Noted, not defended
   against — defending now would be speculative.
4. **`inPricePane` is a soft guard.** It falls back to "inside" when
   `chart.panes()[0].getHeight` is unavailable. Harmless in v5.3.0, where it is
   always available.

---

# Fix round 1 — review findings

Commit: `b6f9d4e`-to-be, on top of `cf827ca`. Four changes: the two Important
findings, the extensibility blocker, and the bundled regression guard. Nothing
from the deferred-minors list was touched; the diff is 4 files, +74/-32.

## F1 — generation guard for overlapping loads (`drawings.js`)

`load()` detached, awaited `/api/drawings` and adopted whatever came back with
no check that it was still the current load. `loadChart` is equally re-entrant,
so two timeframe clicks during one in-flight `/api/chart` left **both**
instruments' drawings attached and painted — the exact invariant `detachAll()`
exists to hold.

A monotonic `_gen` on the store closes both halves:

- `load()` does `const mine = ++this._gen` before detaching, and returns without
  adopting if `this._gen !== mine` after the await.
- `commit()` captures `this._gen` before its POST and calls `discard(p)` instead
  of re-keying if it changed, so a draft whose symbol changed mid-write cannot
  become a detached orphan in the new instrument's map. `discard` runs while
  `p.id` is still null, so it removes the draft key and can never delete a live
  row id belonging to the new instrument.

The row itself was already correct — the POST body is built before the await.

## F2 — `place()` is now arity-generic (`main.js`)

It previously created all `need` anchors on the first press and only ever moved
`points.length - 1`, so any kind with three or more anchors would commit with the
intermediate ones stacked on anchor 0 — invisible, since `store.anchors(kind)`
reads as if n were supported.

Rewritten around `draft.placed`: each press fixes the next anchor, a new
`preview(pt)` helper carries every anchor the pointer has not fixed yet, and the
draft commits when `placed` reaches the anchor count. One press per anchor at any
arity — a level finishes on press 1, a trendline on press 2, and a three-anchor
kind needs no change here. The `pointerup` press-drag-release path now calls
`place(p)` rather than `commitDraft()`, so one gesture fixes one anchor by the
same rule. Behaviour for the existing 1- and 2-anchor kinds is unchanged, and
verified below.

One deliberate behaviour change: a press whose pixel cannot be converted to a
`{ts, price}` (off scale) now places nothing, where before it committed the draft
wherever the preview had stopped. Ignoring the press is the safer reading.

## F3 — repaint moved into `base.js attached()` (extensibility blocker)

My `_attach()` in the store could never reach Task 8's transient `Measure`:
`store.draft()` requires the kind to be in `KINDS`, which `measure` must never
join because the DB CHECK rejects it, so `Measure` must call
`series.attachPrimitive` directly and would have been invisible.

`this.requestUpdate()` now ends `DrawingPrimitive.attached()`, where it covers
every primitive however it was attached. `_attach()` is gone and both call sites
are back to plain `series.attachPrimitive(p)`. The v5 gotcha is documented at the
one place that now handles it.

## F4 — regression guards (`tests/test_chart_page.py`)

Three assertions added to `test_drawing_modules_implement_the_v5_primitive_contract`,
in the served-source-text style. They pin call sites rather than names, because a
name-only check would pass against the very regressions they guard:

- `requestUpdate()` must appear **inside `attached()`** — the source is sliced
  between `attached({` and `detached()`. A bare `"requestUpdate" in base` would
  match the method definition and the three other callers, and stay green while
  every drawing went invisible after a symbol switch.
- `secToMs` in `base.js` — the named ms<->s boundary.
- `store.count("this._gen !== mine") == 2` — the guard expression itself, so
  deleting either of the two guards fails the suite.

### Mutation-tested, because a guard that cannot fail is not a guard

| Mutation | Result |
|---|---|
| drop `this.requestUpdate();` from `attached()` | `tests/test_chart_page.py:171: AssertionError` — **FAILED** |
| drop `if (this._gen !== mine) return 0;` from `load()` | `tests/test_chart_page.py:181: AssertionError` — **FAILED** |

Both files restored byte-for-byte afterwards and the suite re-run green.

## Tests

```
$ python -m pytest tests/test_chart_page.py -q
..............                                                           [100%]
14 passed in 0.64s

$ python -m pytest tests/ -q -m "not live"
........................................................................ [ 92%]
............................                                             [100%]
388 passed, 4 deselected in 8.19s
```

Baseline held exactly: **388 passed, 4 deselected**.

## Browser check — finding 1, with a negative control

Seeded one `hline` per timeframe on `SOL-USDT-SWAP` so each is identifiable by
price: 1D -> id 11 @ 100, 4H -> id 12 @ 200, 1H -> id 13 @ 300. Loaded 1D, then
clicked `1h` and `4h` back to back. Both loads were genuinely concurrent — read
between the clicks, `state.tf` was already `4H` while `store.tf` was still `1D`.

**With the guard (the shipped code):**

```
{pageTf: "4H", storeTf: "4H", attached: [{id: 12, price: 200}]}
```

Only the 4H row. `store.tf` agrees with the page. Console: "No console logs."

**Negative control — guard temporarily removed from `load()`, same gesture:**

```
{pageTf: "4H", storeTf: "1H", attached: [{id: 12, price: 200},
                                         {id: 13, price: 300}]}
```

Both instruments' drawings attached at once, and the store's `tf` disagreeing
with the chart — the finding reproduced exactly as described. Guard restored,
re-run, back to the single row.

### Regression checks on the paths I rewrote

- **Two-anchor placement:** trendline drawn press -> hover -> press. Committed
  anchors land at **exactly the two press positions**, not at the intervening
  hover: pressed (200,300) and (500,150), stored pixels (200,300) and (500,150).
  Toolbar returned to `cursor`, row written.
- **One-anchor placement:** hline placed in a single press, one anchor, row
  written, price-axis label drawn.
- **Repaint from its new home:** 4H -> 1D -> 4H round trip; the trendline and
  hline repaint immediately on arrival, with no crosshair movement. The fix still
  works from `base.js`.
- **Pane guard still honoured:** a press in the volume pane placed nothing.
- Console clean throughout.

Cleanup: all seeded and test rows cleared (`drawings` table empty), viewport
reset, server stopped.

## Concerns

1. **The add-POST/drag race is *not* in fact closed by the generation
   mechanism, and I have left it open as instructed.** The guard fires on
   `this._gen` changing, which only happens on a *load*. The race I reported is a
   drag released while the drawing's own add-POST is still in flight, with no
   load involved — `_gen` is unchanged, so neither new guard sees it, and
   `endDrag`'s `d.prim.id == null` bail still drops that one update silently
   (`main.js:198`). I did as asked and added no separate guard; flagging plainly
   that the finding's note is mistaken rather than leaving it to look closed. The
   fix, if wanted, is three lines in `commit()`: snapshot `p.toJSON().points`
   before the POST and `await this.update(p.id)` after re-keying if they differ.
   The window is one POST round trip, so it is only reachable on a slow link.
2. `place()` no longer commits on an unconvertible press (see F2). I judged that
   an improvement, but it is a behaviour change beyond the literal finding.
3. All prior concerns from the first pass stand unchanged.
