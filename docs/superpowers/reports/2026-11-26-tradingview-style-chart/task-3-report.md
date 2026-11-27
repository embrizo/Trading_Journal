# Task 3 report

## Implemented
- web.py: unauthenticated GET /api/drawings (400 if symbol/tf missing); `_make_drawings_handler` (add/update/remove/clear) registered under `write_token`; log line extended. Validation before DB: kind in storable set, points non-empty list of finite numeric {ts, price}, style dict. update with neither points nor style -> 400 "update needs points and/or style". update/remove unknown id -> 404. POST returns {ok, drawings[, id]} (list for the row's symbol/tf).
- tools.py `Tools.drawings` (alias-resolved), mcp_server.py `journal_drawings` (FACT docstring).
- tests/test_drawings_api.py: brief verbatim + extra case `{"action":"update","id":1}` -> "points".

## TDD
RED: `python -m pytest tests/test_drawings_api.py -q` -> `10 failed in 1.01s` (HTTP tests AssertionError on status since route missing; tools test `AttributeError: 'Tools' object has no attribute 'drawings'`). Only the output tail was captured, so the exact 404 status text was not quoted.
GREEN: `10 passed in 0.59s`. Full: `371 passed, 4 deselected in 7.92s` (361 + 10).

## Self-review / concerns
- Symbol is upper-cased/stripped in handler (no alias resolution; handler signature has no Tools). Tools.drawings resolves aliases for the coach.
- update/remove fetch symbol/tf via a direct `db.conn` SELECT (to build the response list); no DB getter exists. web.py already uses db.conn directly.
- Added `import math` to web.py.

## Fix round 1
Changed: `_make_drawings_handler(cfg, db, tools, respond)`; `tools._sym(...)` (after `.strip()`) in GET `api_drawings` and POST add/clear; symbol/tf must be `str` (null -> 400 "symbol and tf must be strings"). Tests: 2 null cases added to the bad-request table; new `test_alias_symbol_is_stored_canonical_and_visible_everywhere` (POST "pepe", GET as PEPE/pepe/canonical, and Tools.drawings).
Command: `python -m pytest tests/test_drawings_api.py -q` -> `13 passed in 0.69s`
Full: `python -m pytest tests/ -q -m "not live"` -> `374 passed, 4 deselected in 10.93s`
