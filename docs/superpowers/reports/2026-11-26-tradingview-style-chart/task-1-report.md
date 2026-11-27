# Task 1 report: drawings table + DB methods

Status: DONE_WITH_CONCERNS (baseline count discrepancy only; no failures)

Commit: bdfd63a feat(journal): drawings table + CRUD for the chart page

## Implemented
- `_SCHEMA` in db.py: `drawings` table + `idx_drawings_sym` verbatim from brief. No migration, SCHEMA_VERSION unchanged.
- JournalDB methods under `# ── chart drawings ──` banner after `alerts_active`: `drawing_add`, `drawing_update`, `drawing_remove`, `drawings_for` (decodes points/style; style NULL -> None; ordered by id), `drawings_clear`.
- `drawing_update` always bumps `updated_ts`, sets points/style only when not None, never touches `created_ts`; returns `rowcount > 0`.
- Uses existing `now_ms()` and existing `json` import. tests/test_drawings.py exactly as brief.

## TDD evidence
RED: `python -m pytest tests/test_drawings.py -q`
```
E       AttributeError: 'JournalDB' object has no attribute 'drawing_add'
...
6 failed in 0.18s
```
Expected: methods did not exist.

GREEN: `python -m pytest tests/test_drawings.py -q`
```
......                                                                   [100%]
6 passed in 0.06s
```
Full: `python -m pytest tests/ -q -m "not live"`
```
349 passed, 4 deselected in 8.34s
```

## Concern
Brief expected 350 passed / 3 skipped (baseline 344). Actual here: baseline without my file is 343 passed, 4 deselected (no skips); with my 6 tests, 349 passed. 0 failures, so no regression; the stated baseline figures simply differ from this checkout (one test counted as deselected rather than passing/skipped).

## Self-review
Diff matches brief interfaces; no extra helpers; style matches neighbours; output clean. Git warns about LF->CRLF on the new test file (autocrlf; harmless).

Files: src/break_signal/journal/db.py, tests/test_drawings.py
