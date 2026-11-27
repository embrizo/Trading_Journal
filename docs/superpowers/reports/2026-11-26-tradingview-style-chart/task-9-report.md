# Task 9 report: read-only degradation, shortcuts, style picker

Commit: 29ae49c feat(chart): read-only degradation, keyboard shortcuts, style picker

## Implemented
- toolbar.js: `attachToolbar(el, {onTool, canWrite = true})`. With writes off, every tool except `cursor` and `measure` is `disabled` with title `read-only — set web.write_token to draw`; `set()` also refuses those tools.
- drawings.js: `DrawingStore` takes `readOnly`; `add`/`update`/`remove` return `false` without a request; `commit` discards the draft and returns `false`. `update` now sends the MERGED style (server replaces `style` wholesale, so a colour change would otherwise drop a note's text), applies it locally at once (so quick successive changes merge) and rolls back if the POST fails; it calls `requestUpdate()` so the repaint happens.
- main.js: `boot()` reads `/api/config` first (failure => read-only, the safe side), then builds store + toolbar with `canWrite = !!cfg.writes`. Gates: top of `place()` (`store.readOnly && tool !== 'measure'`), drag start in `pointerdown` (select still works, no drag), `Delete`. `Escape` cancels draft, drops ruler, returns to cursor, deselects. `Delete`/`Backspace` removes the selection. Style picker (`syncPicker`/`attachStylePicker`): 6 colours + 3 widths, shown while a saved drawing is selected and writes are on, writes via `store.update(id, null, style)`.
- chart.html: `#style` picker container + CSS, disabled-button CSS. dashboard.html, base.js, server untouched. `measure` not in drawings.js; no `/1000`.

## TDD
RED: `python -m pytest tests/test_chart_page.py -q` (brief's two tests appended)
```
FAILED tests/test_chart_page.py::test_read_only_mode_is_declared_to_the_page
FAILED tests/test_chart_page.py::test_keyboard_shortcuts_documented_on_the_page
2 failed, 20 passed in 0.94s
```
Expected: no `canWrite`/`readOnly` in the served modules, no `Escape` in main.js yet. (The file already had 20 tests, so the total is 22, not the brief's 18.)

GREEN: same command: `22 passed in 0.67s`. Full suite `python -m pytest tests/ -q -m "not live"`: `396 passed, 4 deselected` (baseline 394 + 2).

## Browser (127.0.0.1:8787, SOL-USDT-SWAP 1D, fresh tab; `window.prompt` stubbed with the config token for the writes-on run)
Writes-on: hline drawn (tool returned to cursor); selecting it showed the picker; colour + width clicks persisted (stored style `{width:2,color:"#a78bfa"}` after reload); Escape deselected and hid the picker; Escape mid-trendline (one anchor placed) cancelled the draft, returned to cursor, sent no POST; Delete removed the row (API confirmed empty).
BUG FOUND AND FIXED during this run: my first `update` applied style only after the POST, so two quick clicks each merged onto stale style and the stored style lost the colour (`{width:3}`). Fixed with apply-then-rollback as described; re-verified as above.

Read-only (token blanked, server restarted, `/api/config` writes:false), the five checks:
1. Saved drawings still load and render: yes, the saved hline (104.60) was on screen after reload.
2. Rail visibly disabled with title: yes; trendline/hline/ray/rect/fib/text are disabled (dimmed) with the read-only title; cursor and measure enabled.
3. Gestures do nothing and no request attempted: clicking the disabled button, clicking the chart, dragging the selected line and pressing Delete changed nothing (row id 21 still at its original price, picker hidden, prompt stub called 0 times). `performance.getEntriesByType('resource')` for the page showed only GETs: config, chart, drawings. No POST at all, not even a 403.
4. Measure works: armed, two clicks gave the readout "+225.59 (+1127.63%) 218 bars"; no writes.
5. Console clean: `read_console_messages` onlyErrors returned none (an `unhandledrejection` listener was installed too).

## Cleanup
`web.write_token` in config.yaml restored to its original value (`localdevtoken0000000000000000000`, verified by grep). Test rows 20 and 21 deleted (SOL 1D drawings count 0). Server stopped.

## Files changed
src/break_signal/journal/static/chart/{toolbar,drawings,main}.js, src/break_signal/journal/static/chart.html, tests/test_chart_page.py

## Self-review / concerns
- Concurrent style updates are posted in order locally, but arrival order at the server is not guaranteed; fine for a single viewer.
- The `Delete` gate is a plain early return, and drag is gated at start, so a read-only viewer never desynchronises.
- Browser pane was small (532x342); the picker sits bottom-left over the RSI pane at that size, acceptable.
- Only Escape / Delete / Backspace shortcuts were added (YAGNI); no tool-letter hotkeys.
- Deferred minors listed in the brief were not touched.

## Fix round 1
Changed `DrawingStore.update` (drawings.js): per-drawing promise chain (`p._chain`) so a drawing's POSTs run strictly in call order (closes out-of-order arrival, Finding 2), plus `p._pending` / `p._saved` (last table-confirmed style). When the queue drains, `p.style` is set to `p._saved` if they differ, so any mix of failed/succeeded overlapping writes ends with canvas == table (Finding 1). A failed write rejects only its own caller; the chain continues. `remove` waits for the drawing's chain first.
Tests: `test_read_only_mode_is_declared_to_the_page` now also asserts the exact title text `read-only \u2014 set web.write_token` in toolbar.js, that the first line of `add`, `update` and `remove` bodies is `if (this.readOnly) return false;`, and that `_chain` exists.
Command: `python -m pytest tests/test_chart_page.py -q` -> `22 passed in 0.70s`; `python -m pytest tests/ -q -m "not live"` -> `396 passed, 4 deselected in 7.98s`.
Browser (overlapping only), driving `state.drawings.update` with Promise.all on a saved hline: success case (colour + width together) gave canvas `{"color":"#a78bfa","width":3}` and table identical. Forced-failure case (localStorage token set to a wrong value, prompt stubbed to return null, so both POSTs 403 and reject): both rejected, canvas stayed `{"color":"#a78bfa","width":3}` (rolled back, not showing the unsaved colour/width) and table identical. Config token restored (grep confirms), test row 22 deleted (0 drawings), server stopped.
