# TradingView-style Chart Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** add a full-viewport `/chart` page that reads like TradingView — candles, volume and RSI panes, a crosshair OHLC readout, and a left rail of drawing tools whose drawings persist in `journal.db`.

**Architecture:** a new page served alongside the untouched journal dashboard. `chart.html` is a shell; the logic is ES modules under `static/chart/`, served by a new `add_static` route — no bundler, no npm. Lightweight Charts moves to **v5.3.0** for its pane API; drawing objects are **series primitives** attached to the candlestick series. All numbers (RSI, ATR, volume SMA) are computed in Python by `core/indicators.py` and delivered through the existing `/api/chart`; the page only draws them. Drawings get a `drawings` table and a token-gated REST pair mirroring the existing `watchlist` / `alerts` handlers.

**Tech Stack:** Python 3.11 · aiohttp · SQLite (WAL) · numpy · Lightweight Charts 5.3.0 (UMD standalone from unpkg) · vanilla ES modules

**Spec:** [`docs/superpowers/specs/2026-11-26-tradingview-style-chart-spec.md`](../specs/2026-11-26-tradingview-style-chart-spec.md)

## Working directory

**The code is at `G:\7Days\Trading_Journal`, not `G:\7Days\Break_Signal`** (that path is now an
empty folder and not a git repo). Per `Claude_HANDOFF.md` two clones exist and **the remote is
canonical** — run `git fetch origin && git status && git pull --ff-only origin main` before the
first commit.

## Global Constraints

- Python **3.11+**; **no new Python package may be added** — aiohttp, numpy, pydantic, PyYAML are already present.
- **No Node toolchain, no build step, no npm dependency.** ES modules are served as-is.
- Lightweight Charts pinned to **`5.3.0`**, loaded from `https://unpkg.com/lightweight-charts@5.3.0/dist/lightweight-charts.standalone.production.js`. Verified present on `window.LightweightCharts` in that exact bundle: `createChart`, `CandlestickSeries`, `HistogramSeries`, `LineSeries`, `createSeriesMarkers`; and as methods: `addPane`, `removePane`, `swapPanes`, `setStretchFactor`, `attachPrimitive`, `detachPrimitive`, `coordinateToLogical`, `priceToCoordinate`, `moveToPane`, `paneSize`.
- **v5 API form** (v4 calls are removed, not deprecated): `chart.addSeries(LightweightCharts.CandlestickSeries, opts, paneIndex)`; markers via `const m = LightweightCharts.createSeriesMarkers(series, markers); m.setMarkers(next)` — `series.setMarkers()` no longer exists.
- `core/indicators.py` and `journal/analytics.py` stay **the only places numbers are computed**. No RSI/ATR/ratio arithmetic in JavaScript.
- Reads are unauthenticated. **Every write** checks `_bad_token(req, cfg.web.write_token)` (`hmac.compare_digest`) and returns `403` with `{"error": "forbidden — wrong or missing X-Journal-Token"}`.
- Every JSON response goes through `json_safe()` via the existing `respond()` helper — no `Infinity`/`NaN`.
- `core/` and `notify/base.py` must never import `journal`.
- Symbols are canonical OKX-style instIds (`PEPE-USDT-SWAP`); resolve user input through `tools._sym()`.
- **There is no JS test harness and none is being added.** JS is verified by (a) pytest assertions on the served bytes and (b) a browser smoke check. On this machine OKX is DNS-blocked — use `exchange: binance` in the local `config.yaml` for any live verification.
- **Drawings are page state, not journal records**, so their handler calls `db` directly like `_make_watchlist_handler` does. The "all writes go through `journal/tools.py`" rule exists to protect trade invariants (rule checks, tag seeding, signal auto-link, ctx copy); drawings have none. `Tools.drawings()` exists for the coach to *read*, not as a write funnel.

## Review Focus

1. **Sub-1e-5 prices — the reference symbol itself.** `precisionFor()` caps at 8 decimals, so PEPE's `0.0000035468` renders `0.00000355` and loses a significant digit against TradingView's `0.35468e-5`. Covered in Task 2.
2. **A timeframe the page offers but `bar_seconds()` rejects.** `/chart` exposes `1h`; `config.bar_seconds` is keyed `"1H"`, and an unknown bar raises `ValueError` — a 500 instead of a readable message. Covered in Task 2.
3. **Drawings bleeding across symbols.** Switching `PEPE-USDT-SWAP` → `SOL-USDT-SWAP` must detach and reload, or a line drawn on one is shown — and then saved — on the other. Covered in Task 7.
4. **A drawing anchored past the last bar.** `timeToCoordinate()` returns `null` where there is no bar, so a ray or an extended trendline must fall back to `logicalToCoordinate()` or it silently vanishes. Covered in Task 7.
5. **Writes disabled.** The GCP box runs with `web.write_token` empty and the page public; the rail must degrade to read-only instead of throwing on every drag. Covered in Task 9.

---

### Task 1: `drawings` table and DB methods

**Files:**
- Modify: `src/break_signal/journal/db.py` (append to `_SCHEMA`, add methods near `watchlist_add`, ~line 312)
- Test: `tests/test_drawings.py` (create)

**Interfaces:**
- Consumes: nothing.
- Produces, on `JournalDB`:
  - `drawing_add(symbol: str, tf: str, kind: str, points: list[dict], style: dict | None = None) -> int`
  - `drawing_update(drawing_id: int, points: list[dict] | None = None, style: dict | None = None) -> bool`
  - `drawing_remove(drawing_id: int) -> bool`
  - `drawings_for(symbol: str, tf: str) -> list[dict]` — `points`/`style` returned **decoded**, not JSON strings
  - `drawings_clear(symbol: str, tf: str) -> int` — returns rows deleted

**Decision — no migration step.** `drawings` is a brand-new table, so it goes in `_SCHEMA` with
`CREATE TABLE IF NOT EXISTS` and `SCHEMA_VERSION` stays `3`. This follows the `watchlist` /
`price_alerts` precedent from session 10. The `_MIGRATIONS` rule in `Claude_HANDOFF.md` governs
**new columns on existing tables**, which cannot be created that way.

- [ ] **Step 1: Write the failing test**

```python
# tests/test_drawings.py
import pytest
from break_signal.journal.db import JournalDB

@pytest.fixture
def db():
    d = JournalDB(":memory:")
    yield d
    d.close()

def test_add_round_trips_decoded_points(db):
    pts = [{"ts": 1700000000000, "price": 0.0000035468}, {"ts": 1700003600000, "price": 0.0000036}]
    did = db.drawing_add("PEPE-USDT-SWAP", "1H", "trendline", pts, {"color": "#e9c46a", "width": 2})
    rows = db.drawings_for("PEPE-USDT-SWAP", "1H")
    assert [r["id"] for r in rows] == [did]
    assert rows[0]["points"] == pts                      # decoded, not a JSON string
    assert rows[0]["style"]["color"] == "#e9c46a"
    assert rows[0]["kind"] == "trendline"

def test_scoped_to_symbol_and_tf(db):
    db.drawing_add("PEPE-USDT-SWAP", "1H", "hline", [{"ts": 1, "price": 2}])
    db.drawing_add("SOL-USDT-SWAP", "1H", "hline", [{"ts": 1, "price": 3}])
    db.drawing_add("PEPE-USDT-SWAP", "4H", "hline", [{"ts": 1, "price": 4}])
    assert len(db.drawings_for("PEPE-USDT-SWAP", "1H")) == 1
    assert len(db.drawings_for("SOL-USDT-SWAP", "1H")) == 1

def test_update_changes_points_and_bumps_updated_ts(db):
    did = db.drawing_add("SOL-USDT-SWAP", "1D", "trendline", [{"ts": 1, "price": 2}])
    before = db.drawings_for("SOL-USDT-SWAP", "1D")[0]
    assert db.drawing_update(did, points=[{"ts": 5, "price": 9}]) is True
    after = db.drawings_for("SOL-USDT-SWAP", "1D")[0]
    assert after["points"] == [{"ts": 5, "price": 9}]
    assert after["updated_ts"] >= before["updated_ts"]
    assert after["created_ts"] == before["created_ts"]

def test_update_style_only_keeps_points(db):
    did = db.drawing_add("SOL-USDT-SWAP", "1D", "rect", [{"ts": 1, "price": 2}])
    db.drawing_update(did, style={"color": "#fff"})
    row = db.drawings_for("SOL-USDT-SWAP", "1D")[0]
    assert row["points"] == [{"ts": 1, "price": 2}] and row["style"] == {"color": "#fff"}

def test_remove_and_clear_report_whether_anything_went(db):
    did = db.drawing_add("SOL-USDT-SWAP", "1D", "fib", [{"ts": 1, "price": 2}])
    assert db.drawing_remove(did) is True
    assert db.drawing_remove(did) is False
    assert db.drawing_update(did, points=[{"ts": 1, "price": 1}]) is False
    db.drawing_add("SOL-USDT-SWAP", "1D", "text", [{"ts": 1, "price": 2}])
    db.drawing_add("SOL-USDT-SWAP", "1D", "ray", [{"ts": 1, "price": 2}])
    assert db.drawings_clear("SOL-USDT-SWAP", "1D") == 2
    assert db.drawings_for("SOL-USDT-SWAP", "1D") == []

def test_rejects_unknown_kind(db):
    import sqlite3
    with pytest.raises(sqlite3.IntegrityError):
        db.drawing_add("SOL-USDT-SWAP", "1D", "measure", [{"ts": 1, "price": 2}])
```

`measure` is deliberately **not** a storable kind — it is a transient readout, never saved.

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_drawings.py -q`
Expected: FAIL — `AttributeError: 'JournalDB' object has no attribute 'drawing_add'`

- [ ] **Step 3: Add the table to `_SCHEMA` in `db.py`**

Append after the `price_alerts` block (ends ~line 165), keeping the existing comment style:

```sql
-- Chart drawings (trendlines, levels, boxes, fibs, notes) made on /chart. Page
-- state, not journal records: scoped to (symbol, tf), no rule checks, no link
-- to trades. `measure` is transient and deliberately not storable.
CREATE TABLE IF NOT EXISTS drawings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol     TEXT NOT NULL,
    tf         TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('trendline','hline','ray','rect','fib','text')),
    points     TEXT NOT NULL,
    style      TEXT,
    created_ts INTEGER NOT NULL,
    updated_ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drawings_sym ON drawings(symbol, tf);
```

- [ ] **Step 4: Implement the five methods in `db.py`**

Place them after `alerts_all` under a `# ── chart drawings ──` banner. `points` and `style` are
stored with `json.dumps` and returned with `json.loads` (`style` may be `NULL` → `None`).
`drawing_update` builds its `SET` clause from whichever of `points`/`style` is not `None` and
returns `cur.rowcount > 0`; it must never touch `created_ts`. Use the module's existing
`now_ms()` for both timestamps.

- [ ] **Step 5: Run the test to verify it passes**

Run: `python -m pytest tests/test_drawings.py -q`
Expected: PASS (6 tests)

- [ ] **Step 6: Confirm nothing else moved**

Run: `python -m pytest tests/ -q -m "not live"`
Expected: the pre-existing count passes, 0 new failures

- [ ] **Step 7: Commit**

```bash
git add src/break_signal/journal/db.py tests/test_drawings.py
git commit -m "feat(journal): drawings table + CRUD for the chart page"
```

---

### Task 2: Indicator series and sub-1e-5 price precision on `/api/chart`

**Files:**
- Modify: `src/break_signal/journal/web.py` (`api_chart`, ~line 121; `api_config`, ~line 81)
- Modify: `src/break_signal/journal/tools.py` (add `indicator_series`, near `snapshot_from_candles` ~line 89)
- Modify: `src/break_signal/config.py` (`bar_seconds`, ~line 63)
- Test: `tests/test_chart_api.py` (create)

**Interfaces:**
- Consumes: `core.indicators.rsi(close, length)`, `core.indicators.sma(src, length)` (numpy arrays in, numpy array out, NaN warmup).
- Produces:
  - `tools.indicator_series(candles: Candles) -> dict[str, list[dict]]` — keys `rsi14`, `rsi_sma14`, `vol_sma20`; each a list of `{"time": <epoch seconds int>, "value": float}` **ascending by time, finite values only**.
  - `/api/chart` response gains `"indicators"` (that dict) and `"params"` (a compact dict of the engine params for the badge). Existing keys unchanged.
  - `/api/config` response gains `"params"` (same shape) and `"exchange"` (`cfg.exchange`, e.g. `"okx"`) — the header's `PEPEUSDT.P · 1h · OKX` line needs it.
  - `config.bar_seconds(bar)` accepts lower-case aliases.

**Timestamp units — read this before writing any `setData` call.** `/api/chart` is already
inconsistent and **must stay that way**:

| Field | Unit | Why it cannot change |
|---|---|---|
| `candles[].time` | **seconds** | existing code already does `int(candles.ts[i]) // 1000` |
| `indicators.*[].time` | **seconds** | new in this task — match the candles |
| `snapshot.lines[].anchor_ts` / `.last_ts` | **milliseconds** | `snapshot_from_candles` is the coach's `market_snapshot` tool output; changing its units would break the MCP contract and `dashboard.html` |
| `signals[].candle_ts`, `trades[].opened_ts` / `.closed_ts` | **milliseconds** | journal row values, consumed by every other front-end |

So the page passes `candles` and `indicators` to Lightweight Charts **as given**, and divides
`snapshot`/`signals`/`trades` timestamps by 1000 — exactly as `dashboard.html` does today. Do not
"tidy" this by converting the snapshot in Python.

- [ ] **Step 1: Write the failing test**

```python
# tests/test_chart_api.py
import asyncio, json
import pytest
from aiohttp.test_utils import TestClient, TestServer

from break_signal.config import Config, Watch, bar_seconds
from break_signal.journal import web as WEB
from break_signal.journal.db import JournalDB
from break_signal.journal.tools import Tools, indicator_series

from .helpers import descending_resistance


def test_bar_seconds_accepts_lowercase_aliases():
    # /chart offers "1h"/"4h"/"1d"; the table is keyed "1H"/"4H"/"1D".
    assert bar_seconds("1h") == bar_seconds("1H") == 3600
    assert bar_seconds("4h") == 14400
    assert bar_seconds("1d") == 86400
    with pytest.raises(ValueError):
        bar_seconds("7s")


def test_indicator_series_shape_and_warmup():
    candles = descending_resistance()
    out = indicator_series(candles)
    assert set(out) == {"rsi14", "rsi_sma14", "vol_sma20"}
    for key, series in out.items():
        times = [p["time"] for p in series]
        assert times == sorted(times), f"{key} not ascending"
        assert all(isinstance(p["time"], int) for p in series), f"{key} time must be int seconds"
        assert all(p["value"] == p["value"] for p in series), f"{key} leaked NaN"
        assert all(abs(p["value"]) != float("inf") for p in series), f"{key} leaked inf"
    # RSI needs 14 bars, its SMA another 13 on top, so the MA starts strictly later
    assert out["rsi_sma14"][0]["time"] > out["rsi14"][0]["time"]
    assert len(out["rsi14"]) < len(candles)
    assert 0.0 <= out["rsi14"][-1]["value"] <= 100.0


def test_api_chart_carries_indicators_and_params(monkeypatch):
    cfg = Config(watches=[Watch(symbol="SOL-USDT-SWAP", timeframe="1D")], web={"enabled": True})
    db = JournalDB(":memory:")
    tools = Tools(db, cfg)
    candles = descending_resistance()

    class _Rest:
        async def fetch_candles(self, session, symbol, tf, bars):
            return candles

    monkeypatch.setattr(WEB, "_chart_rest", lambda exchange: _Rest(), raising=False)
    app = WEB.build_app(cfg, db, [], tools)

    async def go():
        async with TestClient(TestServer(app)) as c:
            raw = await (await c.get("/api/chart?symbol=SOL&tf=1D")).text()
            assert "Infinity" not in raw and "NaN" not in raw
            d = json.loads(raw)
            assert d["candles"][0]["time"] < d["candles"][-1]["time"]
            assert len(d["indicators"]["rsi14"]) > 0
            assert d["params"]["pivot_len"] >= 1 and "atr_break" in d["params"]
            conf = await (await c.get("/api/config")).json()
            assert conf["params"] == d["params"]
            assert conf["exchange"] == "okx"          # header reads "… · OKX"

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_api.py -q`
Expected: FAIL — `ImportError: cannot import name 'indicator_series'`

- [ ] **Step 3: Widen `bar_seconds` in `config.py`**

Normalise the lookup so `1h`/`1H`, `4h`/`4H`, `1d`/`1D`, `1w`/`1W` all resolve, while minute bars
(`15m`) stay lower-case as OKX spells them. Keep raising `ValueError` for anything unknown — the
callers depend on that; only the **key matching** gets more forgiving.

- [ ] **Step 4: Implement `indicator_series(candles)` in `tools.py`**

Place it beside `snapshot_from_candles` so the pure, network-free functions stay together.
Compute `rsi(close, 14)`, `sma(that, 14)` and `sma(volume, 20)`, then emit `{"time", "value"}`
pairs skipping any index whose value is not finite (`math.isfinite`). `time` is
`int(candles.ts[i]) // 1000`.

- [ ] **Step 5: Extract the REST lookup and extend `api_chart` in `web.py`**

Hoist the provider lookup into a module-level `_chart_rest(exchange)` (returning
`data.rest(exchange)`) so tests can substitute it; `api_chart` calls `_chart_rest(cfg.exchange)`.
Then add `"indicators": indicator_series(candles)` and `"params": _params_dict(tools.params)` to
the response, and the same `_params_dict(...)` to `api_config`. `_params_dict` returns the badge
fields only: `pivot_len`, `pivot_len_fine`, `max_pivots`, `max_age`, `look_max`, `min_bars`,
`min_touches`, `max_violations`, `atr_valid`, `atr_touch`, `max_dist`, `max_lines`, `atr_break`,
`vol_mult`, `body_min` — the same numbers the Pine badge shows in the reference screenshot.

- [ ] **Step 6: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_api.py -q`
Expected: PASS (3 tests)

- [ ] **Step 7: Pin the price-precision rule (Review Focus 1)**

Add to `tests/test_chart_api.py`:

```python
@pytest.mark.parametrize("price,expected_decimals", [
    (231.5, 2), (45.67, 3), (2.5, 4), (0.7109, 4),
    (0.064, 5), (0.006416, 6), (0.00035468, 8),
    (0.0000035468, 10),      # PEPE — the reference symbol; 8 dp would read 0.00000355
    (0.00000000123, 12),
])
def test_price_decimals_keeps_five_significant_digits(price, expected_decimals):
    from break_signal.journal.tools import price_decimals
    d = price_decimals(price)
    assert d == expected_decimals
    assert f"%.{d}f" % price != f"%.{d}f" % 0.0        # never collapses to zero
    assert float(f"%.{d}f" % price) == pytest.approx(price, rel=1e-4)
```

Implement `price_decimals(price: float) -> int` in `tools.py` — the server-side source of truth,
mirrored by `format.js` in Task 4 — returning the decimals needed to keep ~5 significant digits,
clamped to `[2, 12]`. Run the test; expected PASS.

- [ ] **Step 8: Run the full suite**

Run: `python -m pytest tests/ -q -m "not live"`
Expected: pre-existing count + 4 new, 0 failures. `test_dashboard.py` must still pass — the new
response keys are additive.

- [ ] **Step 9: Commit**

```bash
git add src/break_signal/journal/web.py src/break_signal/journal/tools.py src/break_signal/config.py tests/test_chart_api.py
git commit -m "feat(web): indicator series + params on /api/chart, 5-sig-digit price decimals"
```

---

### Task 3: `/api/drawings` read, token-gated write, and the coach tool

**Files:**
- Modify: `src/break_signal/journal/web.py` (`_add_dashboard` routes ~line 158, new `_make_drawings_handler` after `_make_alerts_handler` ~line 358)
- Modify: `src/break_signal/journal/tools.py` (`Tools.drawings`)
- Modify: `src/break_signal/journal/mcp_server.py` (register the tool)
- Test: `tests/test_drawings_api.py` (create)

**Interfaces:**
- Consumes: Task 1's `JournalDB.drawing_*` methods; `_bad_token`, `respond` from `web.py`.
- Produces:
  - `GET /api/drawings?symbol=&tf=` → `{"symbol", "tf", "drawings": [...]}`, no auth.
  - `POST /api/drawings` → `{"ok": True, "drawings": [...]}` plus `"id"` on add; actions `add` / `update` / `remove` / `clear`. Registered **only when `cfg.web.write_token` is set**, alongside the existing write routes.
  - `Tools.drawings(symbol: str, tf: str) -> dict` → `{"symbol", "tf", "n", "drawings"}` with symbols resolved through `self._sym`.
  - MCP tool `journal_drawings(symbol, tf)`.

- [ ] **Step 1: Write the failing test**

```python
# tests/test_drawings_api.py
import asyncio, json
import pytest
from aiohttp.test_utils import TestClient, TestServer

from break_signal.config import Config, Watch
from break_signal.journal import web as WEB
from break_signal.journal.db import JournalDB
from break_signal.journal.tools import Tools

TOKEN = "t0ken"
PTS = [{"ts": 1700000000000, "price": 0.0000035468}, {"ts": 1700003600000, "price": 0.0000036}]


def _app(write=True):
    cfg = Config(watches=[Watch(symbol="PEPE-USDT-SWAP", timeframe="1H")],
                 web={"enabled": True, "write_token": TOKEN if write else ""})
    db = JournalDB(":memory:")
    tools = Tools(db, cfg)
    return WEB.build_app(cfg, db, [], tools), db


def test_read_write_round_trip():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            hdr = {"X-Journal-Token": TOKEN}
            r = await c.post("/api/drawings", json={"action": "add", "symbol": "PEPE-USDT-SWAP",
                                                    "tf": "1H", "kind": "trendline", "points": PTS}, headers=hdr)
            assert r.status == 200
            did = (await r.json())["id"]
            d = await (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).json()
            assert [x["id"] for x in d["drawings"]] == [did]
            assert d["drawings"][0]["points"] == PTS
            # a different symbol must not see it (Review Focus 3)
            other = await (await c.get("/api/drawings?symbol=SOL-USDT-SWAP&tf=1H")).json()
            assert other["drawings"] == []
            await c.post("/api/drawings", json={"action": "update", "id": did,
                                                "points": [{"ts": 1, "price": 2}]}, headers=hdr)
            d = await (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).json()
            assert d["drawings"][0]["points"] == [{"ts": 1, "price": 2}]
            await c.post("/api/drawings", json={"action": "remove", "id": did}, headers=hdr)
            d = await (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).json()
            assert d["drawings"] == []

    asyncio.run(go())
    db.close()


def test_write_needs_the_token():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = {"action": "add", "symbol": "PEPE-USDT-SWAP", "tf": "1H",
                    "kind": "hline", "points": [{"ts": 1, "price": 2}]}
            assert (await c.post("/api/drawings", json=body)).status == 403
            assert (await c.post("/api/drawings", json=body,
                                 headers={"X-Journal-Token": "wrong"})).status == 403
            # reads stay open
            assert (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).status == 200

    asyncio.run(go())
    db.close()


def test_route_absent_when_writes_are_off():
    app, db = _app(write=False)

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.post("/api/drawings", json={"action": "clear"})
            assert r.status in (404, 405)
            assert (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).status == 200

    asyncio.run(go())
    db.close()


@pytest.mark.parametrize("body,field", [
    ({"action": "add", "tf": "1H", "kind": "hline", "points": [{"ts": 1, "price": 2}]}, "symbol"),
    ({"action": "add", "symbol": "PEPE-USDT-SWAP", "tf": "1H", "points": []}, "kind"),
    ({"action": "add", "symbol": "PEPE-USDT-SWAP", "tf": "1H", "kind": "nope",
      "points": [{"ts": 1, "price": 2}]}, "kind"),
    ({"action": "add", "symbol": "PEPE-USDT-SWAP", "tf": "1H", "kind": "hline", "points": []}, "points"),
    ({"action": "sideways"}, "action"),
])
def test_bad_requests_are_400_not_500(body, field):
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.post("/api/drawings", json=body, headers={"X-Journal-Token": TOKEN})
            assert r.status == 400, await r.text()
            assert field in (await r.json())["error"]

    asyncio.run(go())
    db.close()


def test_tools_drawings_resolves_aliases():
    app, db = _app()
    cfg = Config(watches=[Watch(symbol="PEPE-USDT-SWAP", timeframe="1H")],
                 journal={"symbol_aliases": {"PEPE": "PEPE-USDT-SWAP"}})
    tools = Tools(db, cfg)
    db.drawing_add("PEPE-USDT-SWAP", "1H", "fib", PTS)
    out = tools.drawings("PEPE", "1H")
    assert out["n"] == 1 and out["symbol"] == "PEPE-USDT-SWAP"
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_drawings_api.py -q`
Expected: FAIL — 404 on `/api/drawings`

- [ ] **Step 3: Implement `_make_drawings_handler(cfg, db, respond)` in `web.py`**

Model it on `_make_alerts_handler`: token check, JSON parse, dispatch on `action`. Validate
before touching the DB so a bad body is a `400` naming the offending field, never a `500` —
`kind` must be in the storable set, `points` must be a non-empty list of `{"ts", "price"}` with
numeric values. Catch `(KeyError, TypeError, ValueError)` → `400` as the alerts handler does.

- [ ] **Step 4: Register the routes in `_add_dashboard`**

`app.router.add_get("/api/drawings", api_drawings)` next to the other reads (always on), and
`app.router.add_post("/api/drawings", _make_drawings_handler(cfg, db, respond))` inside the
existing `if cfg.web.write_token:` block. Extend that block's `log.info` to name the new path.

- [ ] **Step 5: Implement `Tools.drawings` and register the MCP tool**

`Tools.drawings` resolves the symbol with `self._sym` and returns the dict above. In
`mcp_server.py` register `journal_drawings` following the existing tool-registration pattern,
with a docstring that marks it **FACT (what the trader drew by hand)** so the coach cites it as
the user's own marking, not an engine calculation.

- [ ] **Step 6: Run the test to verify it passes**

Run: `python -m pytest tests/test_drawings_api.py -q`
Expected: PASS (9 tests)

- [ ] **Step 7: Commit**

```bash
git add src/break_signal/journal/web.py src/break_signal/journal/tools.py src/break_signal/journal/mcp_server.py tests/test_drawings_api.py
git commit -m "feat(web): /api/drawings read+write, journal_drawings coach tool"
```

---

### Task 4: `/chart` page shell — static modules, candles, timeframe buttons

**Files:**
- Create: `src/break_signal/journal/static/chart.html`
- Create: `src/break_signal/journal/static/chart/api.js`
- Create: `src/break_signal/journal/static/chart/format.js`
- Create: `src/break_signal/journal/static/chart/panes.js`
- Create: `src/break_signal/journal/static/chart/main.js`
- Modify: `src/break_signal/journal/web.py` (`_add_dashboard`: `/chart` route + static route)
- Test: `tests/test_chart_page.py` (create)

**Interfaces:**
- Consumes: `/api/config` and `/api/chart` from Task 2 (`indicators`, `params`, candle `time` in seconds); `price_decimals` semantics.
- Produces, as ES-module exports later tasks import:
  - `api.js` — `getJSON(url)`, `postJSON(url, body)` (adds `X-Journal-Token`, re-prompts once on 403), `tokenStore` (`get`/`set`, try/catch-wrapped `localStorage`).
  - `format.js` — `priceDecimals(price) -> number` (mirrors Python `price_decimals`), `fmt(x, d)`, `pctChange(a, b)`.
  - `panes.js` — `buildChart(container) -> {chart, price, panes}` where `price` is the candlestick series and `panes` is `{price: 0}` for now; Task 5 adds `volume` and `rsi`.
  - `main.js` — `boot()`, plus `loadChart(symbol, tf, {fit})` on the module's state object.

**Layout contract for `chart.html`:** `html, body { height:100%; margin:0; overflow:hidden }`;
a fixed 44 px top bar, a 48 px left rail (empty placeholder until Task 7), and the chart filling
the rest via `position:absolute; inset:44px 0 0 48px`. Reuse the dashboard's `:root` custom
properties verbatim so the two pages match.

- [ ] **Step 1: Write the failing test**

```python
# tests/test_chart_page.py
import asyncio
import pytest
from aiohttp.test_utils import TestClient, TestServer

from break_signal.config import Config, Watch
from break_signal.journal import web as WEB
from break_signal.journal.db import JournalDB
from break_signal.journal.tools import Tools

LWC = "lightweight-charts@5.3.0"


def _app():
    cfg = Config(watches=[Watch(symbol="PEPE-USDT-SWAP", timeframe="1H")], web={"enabled": True})
    db = JournalDB(":memory:")
    return WEB.build_app(cfg, db, [], Tools(db, cfg)), db


def test_chart_page_served_and_pinned_to_v5():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get("/chart")
            assert r.status == 200
            body = await r.text()
            assert LWC in body, "library must be pinned to the verified 5.3.0 build"
            assert "no-cache" in r.headers.get("Cache-Control", "")
            assert 'type="module"' in body
            # v4 call forms must not survive anywhere on this page
            for dead in ("addCandlestickSeries", "addLineSeries", "addHistogramSeries"):
                assert dead not in body
            # the dashboard is untouched by this task
            assert (await c.get("/")).status == 200

    asyncio.run(go())
    db.close()


@pytest.mark.parametrize("path", [
    "/static/chart/api.js", "/static/chart/format.js",
    "/static/chart/panes.js", "/static/chart/main.js",
])
def test_modules_are_served_as_javascript(path):
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get(path)
            assert r.status == 200, path
            assert "javascript" in r.headers.get("Content-Type", "")
            assert "export" in await r.text()

    asyncio.run(go())
    db.close()


def test_static_route_does_not_escape_the_static_dir():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get("/static/../../config.py")
            assert r.status in (403, 404)

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: FAIL — 404 on `/chart`

- [ ] **Step 3: Add the `/chart` and `/static` routes in `web.py`**

An `async def chart_page(_req)` returning `FileResponse(STATIC / "chart.html",
headers={"Cache-Control": "no-cache"})` — the same revalidate reasoning as `index`, which the
comment there already explains. Then
`app.router.add_static("/static/", STATIC, show_index=False, follow_symlinks=False)`.

- [ ] **Step 4: Write `format.js` and `api.js`**

`priceDecimals` must return the same values as Python's `price_decimals` for the Task 2
parametrised table — that table is the shared contract. `api.js` lifts the dashboard's existing
`j()` / `postJSON()` / `store` logic unchanged in behaviour, as ES exports.

- [ ] **Step 5: Write `panes.js` with the v5 call form**

```js
export function buildChart(container) {
  const LC = window.LightweightCharts;
  const chart = LC.createChart(container, CHART_OPTS);
  const price = chart.addSeries(LC.CandlestickSeries, CANDLE_OPTS, 0);
  return { chart, price, panes: { price: 0 } };
}
```

`CHART_OPTS` carries the dark theme from the dashboard plus
`crosshair: { mode: LC.CrosshairMode.Normal }` and dashed crosshair lines, and
`timeScale: { timeVisible: true, rightOffset: 8 }` so there is room to draw past the last bar.

- [ ] **Step 6: Write `chart.html` and `main.js`**

`boot()` reads `/api/config`, fills the symbol input, writes the
`<symbol> · <tf> · <EXCHANGE>` header line from `cfg.exchange`, and renders `1h` / `4h` / `D`
buttons (values `1H` / `4H` / `1D`), marking the active one. `loadChart` fetches
`/api/chart?symbol=&tf=&bars=500`, calls `price.setData(d.candles)` — the API already returns
`time` in seconds, so **no `/1000` anywhere in the page** — and applies
`price.applyOptions({ priceFormat: { type:'price', precision:p, minMove:10**-p } })` with
`p = priceDecimals(lastClose)`. Symbol and timeframe go in the URL query so a chart is linkable,
and are read back on boot.

- [ ] **Step 7: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (6 tests)

- [ ] **Step 8: Verify in a real browser**

Start the service with a local `config.yaml` using `exchange: binance` (OKX is DNS-blocked on this
machine) and `web.enabled: true`, then open `http://127.0.0.1:8787/chart?symbol=PEPE-USDT-SWAP&tf=1H`.
Expected: candles fill the viewport, the price axis reads ten decimals for PEPE, the three
timeframe buttons switch data, and the browser console is free of errors.

- [ ] **Step 9: Commit**

```bash
git add src/break_signal/journal/static/chart.html src/break_signal/journal/static/chart/ src/break_signal/journal/web.py tests/test_chart_page.py
git commit -m "feat(chart): /chart page shell on Lightweight Charts v5 with candles + timeframes"
```

---

### Task 5: Volume and RSI panes

**Files:**
- Modify: `src/break_signal/journal/static/chart/panes.js`
- Modify: `src/break_signal/journal/static/chart/main.js`
- Test: `tests/test_chart_page.py` (extend)

**Interfaces:**
- Consumes: `buildChart` from Task 4; `d.indicators.{rsi14,rsi_sma14,vol_sma20}` from Task 2.
- Produces: `buildChart` now returns `{chart, price, volume, rsi, rsiMa, panes: {price:0, volume:1, rsi:2}}`.

**Pane construction (v5, verified API):** `chart.addPane()` twice, then place each series with the
`paneIndex` argument. Relative heights come from `chart.panes()[i].setStretchFactor(n)` —
price `3`, volume `1`, RSI `1`, which matches the reference screenshot's proportions. Volume uses
its own price scale so it never squashes the candles: give the histogram
`priceScaleId: ''` with `scaleMargins`.

- [ ] **Step 1: Write the failing test**

```python
def test_page_builds_three_panes_with_rsi_bands():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            js = await (await c.get("/static/chart/panes.js")).text()
            assert js.count("addPane()") == 2, "price + volume + RSI = two extra panes"
            assert "setStretchFactor" in js
            assert "HistogramSeries" in js and "LineSeries" in js
            # RSI guide lines at the standard 30/70, drawn as price lines not series
            assert "createPriceLine" in js and "70" in js and "30" in js
            main = await (await c.get("/static/chart/main.js")).text()
            for key in ("rsi14", "rsi_sma14", "vol_sma20"):
                assert key in main, f"{key} must be consumed by the page"

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py::test_page_builds_three_panes_with_rsi_bands -q`
Expected: FAIL — `addPane()` count is 0

- [ ] **Step 3: Add the panes in `panes.js`**

Create the volume pane and the RSI pane, add `HistogramSeries` (volume, pane 1) and two
`LineSeries` (RSI and its SMA, pane 2), set stretch factors 3/1/1, and attach `createPriceLine`
guides at 70 and 30 on the RSI series plus a mid line at 50. Colours: volume bars take `--up` /
`--dn` per bar direction, RSI the accent purple, its SMA the `--res` yellow — matching the
screenshot.

- [ ] **Step 4: Feed the panes in `main.js`**

In `loadChart`, set volume data from `d.candles` (`{time, value: volume, color: close>=open ? up : dn}`)
and the two RSI series from `d.indicators`. Guard every series against a missing or empty
indicator array — a short backfill legitimately yields none, and that must render an empty pane,
not throw.

- [ ] **Step 5: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (7 tests)

- [ ] **Step 6: Verify in a real browser**

Reload `/chart`. Expected: three stacked panes sharing one time axis; dragging the time scale
moves all three together; the RSI pane shows two lines and the 30/70 guides.

- [ ] **Step 7: Commit**

```bash
git add src/break_signal/journal/static/chart/panes.js src/break_signal/journal/static/chart/main.js tests/test_chart_page.py
git commit -m "feat(chart): volume and RSI panes"
```

---

### Task 6: Crosshair OHLC legend, indicator badge, engine lines and markers

**Files:**
- Create: `src/break_signal/journal/static/chart/legend.js`
- Modify: `src/break_signal/journal/static/chart/main.js`
- Test: `tests/test_chart_page.py` (extend)

**Interfaces:**
- Consumes: `chart.subscribeCrosshairMove(handler)` → `param.time`, `param.seriesData`; `d.snapshot.lines`, `d.signals`, `d.trades`, `d.params` from `/api/chart`.
- Produces: `legend.js` exports `attachLegend({chart, price, els}) -> {update(bar, prev), setBadge(text)}`, where `els` names the DOM nodes for symbol, OHLC and badge.

**Behaviour:** on crosshair move, show that bar's `O H L C` and its change vs the previous bar,
coloured by sign. When the pointer leaves the chart (`param.time` undefined) fall back to the
**last** bar rather than blanking — that is what TradingView does and what the screenshot shows.
The badge reads `BreakSignal` followed by the `params` values in the engine's own order, mirroring
the Pine badge in the reference.

- [ ] **Step 1: Write the failing test**

```python
def test_legend_and_overlays_are_wired():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            leg = await (await c.get("/static/chart/legend.js")).text()
            assert "subscribeCrosshairMove" in leg
            assert "seriesData" in leg
            main = await (await c.get("/static/chart/main.js")).text()
            # engine lines + stored markers, as the dashboard already draws them
            assert "snapshot" in main and "createSeriesMarkers" in main
            assert "setMarkers" in main
            assert "anchor_ts" in main and "last_ts" in main
            assert "params" in main, "indicator badge reads /api/chart params"

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py::test_legend_and_overlays_are_wired -q`
Expected: FAIL — `/static/chart/legend.js` returns 404

- [ ] **Step 3: Implement `legend.js`**

`attachLegend` subscribes to crosshair moves, reads the candle from
`param.seriesData.get(price)`, and writes the formatted string into the header nodes using
`priceDecimals` for each of O/H/L/C. It keeps the last bar as the fallback value.

- [ ] **Step 4: Port the lines and markers into `main.js`**

Port the dashboard's overlay logic to the v5 call form: one
`chart.addSeries(LC.LineSeries, {...}, 0)` per `snapshot.lines` entry, and markers through
`createSeriesMarkers(price, markers)` — keep the returned handle so later loads call
`.setMarkers(next)` instead of recreating it. Remove every line series on reload, exactly as
`loadChart` does today. **These three sources are in milliseconds** (see the units table in
Task 2): `anchor_ts`, `last_ts`, `candle_ts`, `opened_ts` and `closed_ts` all need `/1000` here,
while `candles` and `indicators` do not.

- [ ] **Step 5: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (8 tests)

- [ ] **Step 6: Verify in a real browser**

Reload `/chart` on a symbol that has stored signals. Expected: the header OHLC follows the
crosshair and holds the last bar when the pointer leaves; yellow resistance and blue support
lines are drawn; signal arrows and trade markers appear on the right bars.

- [ ] **Step 7: Commit**

```bash
git add src/break_signal/journal/static/chart/legend.js src/break_signal/journal/static/chart/main.js tests/test_chart_page.py
git commit -m "feat(chart): crosshair OHLC legend, indicator badge, engine lines and markers"
```

---

### Task 7: Drawing primitives — base, trendline, horizontal line

**Files:**
- Create: `src/break_signal/journal/static/chart/primitives/base.js`
- Create: `src/break_signal/journal/static/chart/primitives/trendline.js`
- Create: `src/break_signal/journal/static/chart/primitives/hline.js`
- Create: `src/break_signal/journal/static/chart/drawings.js`
- Create: `src/break_signal/journal/static/chart/toolbar.js`
- Modify: `src/break_signal/journal/static/chart.html` (left rail markup)
- Modify: `src/break_signal/journal/static/chart/main.js`
- Test: `tests/test_chart_page.py` (extend)

**Interfaces:**
- Consumes: Task 3's `/api/drawings`; `series.attachPrimitive(p)` / `detachPrimitive(p)`; `chart.timeScale().timeToCoordinate/coordinateToLogical/logicalToCoordinate`; `series.priceToCoordinate/coordinateToPrice`.
- Produces:
  - `base.js` — `class DrawingPrimitive` with `constructor({kind, points, style})`, the v5 hooks `paneViews()`, `updateAllViews()`, `attached({chart, series, requestUpdate})`, `detached()`, plus `hitTest(x, y) -> boolean`, `movePoint(i, {ts, price})`, `toJSON()`. Also exports `pointToPixels(ctx, point)` and `distanceToSegment(px, py, ax, ay, bx, by)`.
  - `trendline.js` / `hline.js` — `class Trendline extends DrawingPrimitive`, `class HLine extends DrawingPrimitive`, each supplying a renderer.
  - `drawings.js` — `const KINDS = {trendline: Trendline, hline: HLine}`, the kind→class registry Task 8 extends; and `class DrawingStore` with `load(symbol, tf)`, `add(kind, points)`, `update(id, points, style)`, `remove(id)`, `clear()`, `detachAll()`, `selected`.
  - `toolbar.js` — `attachToolbar(el, {onTool}) -> {active(), set(tool)}`; tools `cursor`, `trendline`, `hline` in this task.

**Coordinate rule (Review Focus 4):** `timeToCoordinate` returns `null` past the last bar, so
`pointToPixels` must fall back to `logicalToCoordinate(timeToIndex-equivalent)` derived from the
bar spacing. Implement it once in `base.js`; every primitive uses it. A trendline whose second
anchor sits beyond the newest candle must still render.

**Symbol scoping (Review Focus 3):** `DrawingStore.load` calls `detachAll()` first, so a symbol or
timeframe change can never leave another instrument's primitives attached — and therefore can
never save them onto the new symbol.

- [ ] **Step 1: Write the failing test**

```python
def test_drawing_modules_implement_the_v5_primitive_contract():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            base = await (await c.get("/static/chart/primitives/base.js")).text()
            for hook in ("paneViews", "updateAllViews", "attached", "detached"):
                assert hook in base, f"primitive must implement {hook}"
            assert "hitTest" in base and "distanceToSegment" in base
            # Review Focus 4 — must not rely on timeToCoordinate alone
            assert "logicalToCoordinate" in base, "needs a past-the-last-bar fallback"
            store = await (await c.get("/static/chart/drawings.js")).text()
            assert "attachPrimitive" in store and "detachPrimitive" in store
            assert "detachAll" in store and "KINDS" in store
            assert "/api/drawings" in store
            main = await (await c.get("/static/chart/main.js")).text()
            assert "detachAll" in main, "Review Focus 3 — reload must clear the old symbol"
            for mod in ("primitives/trendline.js", "primitives/hline.js", "toolbar.js"):
                r = await c.get(f"/static/chart/{mod}")
                assert r.status == 200, mod

    asyncio.run(go())
    db.close()


def test_chart_page_has_the_left_rail():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            for tool in ("cursor", "trendline", "hline"):
                assert f'data-tool="{tool}"' in body, tool

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: FAIL — 404 on `primitives/base.js`

- [ ] **Step 3: Implement `base.js`**

The class stores `points` as `{ts, price}` in data space and converts on every draw, so drawings
survive pan, zoom and reload. `paneViews()` returns one view whose `renderer().draw(target)` uses
`target.useBitmapCoordinateSpace` to stay crisp on HiDPI. `hitTest` is `distanceToSegment(...) <= 6`
pixels. `distanceToSegment` is the standard point-to-segment projection clamped to `[0,1]`.

- [ ] **Step 4: Implement `trendline.js` and `hline.js`**

`Trendline` draws a segment between its two points plus two square handles when selected. `HLine`
takes one point, draws a full-width horizontal line and a right-edge price label via
`priceAxisViews()`.

- [ ] **Step 5: Implement `drawings.js` and `toolbar.js`**

`DrawingStore` owns the id→primitive map, attaches to the candlestick series, and persists through
`/api/drawings`. New drawings call `add` on mouse-up; a dragged handle calls `update` on release,
not on every mouse-move. `attachToolbar` is a plain click-to-select state machine over the rail's
`data-tool` buttons.

- [ ] **Step 6: Wire drawing into `main.js`**

Pointer handlers on the chart container: with a tool active, first click sets point A, move
previews, second click (or mouse-up after a drag) commits and returns the toolbar to `cursor`.
With `cursor` active, a click hit-tests the primitives to select, drag moves a handle or the whole
object, and `Delete` removes the selection. `loadChart` calls `store.load(symbol, tf)` after
`setData`, and `store.detachAll()` before it.

- [ ] **Step 7: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (10 tests)

- [ ] **Step 8: Verify the full persistence loop in a browser**

With `web.write_token` set, on `/chart?symbol=PEPE-USDT-SWAP&tf=1H`: draw a trendline, hard-refresh
— it is still there; switch to `SOL-USDT-SWAP` — it is gone; switch back — it returns. Drag an
endpoint past the newest candle — it still renders. Confirm with
`GET /api/drawings?symbol=PEPE-USDT-SWAP&tf=1H` that exactly one row exists and that no row was
written against `SOL-USDT-SWAP`.

- [ ] **Step 9: Commit**

```bash
git add src/break_signal/journal/static/chart/ src/break_signal/journal/static/chart.html tests/test_chart_page.py
git commit -m "feat(chart): drawing primitives — trendline and horizontal line, persisted"
```

---

### Task 8: Remaining drawing tools — ray, rectangle, fib, text, measure

**Files:**
- Create: `src/break_signal/journal/static/chart/primitives/ray.js`
- Create: `src/break_signal/journal/static/chart/primitives/rect.js`
- Create: `src/break_signal/journal/static/chart/primitives/fib.js`
- Create: `src/break_signal/journal/static/chart/primitives/text.js`
- Create: `src/break_signal/journal/static/chart/primitives/measure.js`
- Modify: `src/break_signal/journal/static/chart/drawings.js` (kind→class registry)
- Modify: `src/break_signal/journal/static/chart.html` (rail buttons)
- Test: `tests/test_chart_page.py` (extend)

**Interfaces:**
- Consumes: Task 7's `DrawingPrimitive`, `DrawingStore`, `attachToolbar`.
- Produces: `Ray`, `Rect`, `Fib`, `TextNote`, `Measure` classes, all registered in the store's
  `KINDS` map. `Measure` is registered in the **toolbar** only — it is never persisted and is
  removed on the next click.

**Fib levels are fixed:** `0, 0.236, 0.382, 0.5, 0.618, 0.786, 1` — drawn as horizontal lines
between the two anchors with the ratio and the price labelled at the right.

- [ ] **Step 1: Write the failing test**

```python
@pytest.mark.parametrize("mod", ["ray", "rect", "fib", "text", "measure"])
def test_every_tool_module_is_served(mod):
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get(f"/static/chart/primitives/{mod}.js")
            assert r.status == 200
            assert "extends DrawingPrimitive" in await r.text()

    asyncio.run(go())
    db.close()


def test_fib_levels_and_measure_is_transient():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            fib = await (await c.get("/static/chart/primitives/fib.js")).text()
            for lvl in ("0.236", "0.382", "0.5", "0.618", "0.786"):
                assert lvl in fib, lvl
            store = await (await c.get("/static/chart/drawings.js")).text()
            for kind in ("trendline", "hline", "ray", "rect", "fib", "text"):
                assert kind in store, kind
            # measure must not be in the persisted registry — the DB CHECK rejects it
            assert "measure" not in store
            body = await (await c.get("/chart")).text()
            for tool in ("ray", "rect", "fib", "text", "measure"):
                assert f'data-tool="{tool}"' in body, tool

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: FAIL — 404 on `primitives/ray.js`

- [ ] **Step 3: Implement the five primitives**

Each extends `DrawingPrimitive` and supplies its own renderer. `Ray` extends from A through B to
the right edge. `Rect` fills with 12 % alpha and strokes the border. `TextNote` prompts for its
string on creation and keeps it in `style.text`. `Measure` draws the box plus a label reading the
price delta, the percentage and the bar count, and is dropped on the next click.

- [ ] **Step 4: Register the kinds and add the rail buttons**

Extend the store's `KINDS` map with the five persisted classes, and `chart.html`'s rail with the
matching `data-tool` buttons, keeping the icon style from Task 7.

- [ ] **Step 5: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (16 tests)

- [ ] **Step 6: Verify in a real browser**

Draw one of each. Expected: all six persist across a refresh; `measure` shows its readout and
vanishes on the next click; `GET /api/drawings` lists six rows and no `measure`.

- [ ] **Step 7: Commit**

```bash
git add src/break_signal/journal/static/chart/ src/break_signal/journal/static/chart.html tests/test_chart_page.py
git commit -m "feat(chart): ray, rectangle, fib, text and measure tools"
```

---

### Task 9: Read-only degradation, keyboard shortcuts, style picker

**Files:**
- Modify: `src/break_signal/journal/static/chart/toolbar.js`
- Modify: `src/break_signal/journal/static/chart/drawings.js`
- Modify: `src/break_signal/journal/static/chart.html`
- Modify: `src/break_signal/journal/static/chart/main.js`
- Test: `tests/test_chart_page.py` (extend)

**Interfaces:**
- Consumes: `/api/config`'s existing `writes` boolean — already returned by `api_config`.
- Produces: `attachToolbar(el, {onTool, canWrite})`; `DrawingStore` gains a `readOnly` flag that
  makes `add`/`update`/`remove` no-ops returning `false`.

**Read-only behaviour (Review Focus 5):** when `cfg.writes` is false the rail renders disabled with
a title explaining why, drawing gestures are ignored, and existing drawings still **load and
render**. No request is attempted, so nothing can 403 mid-drag.

- [ ] **Step 1: Write the failing test**

```python
def test_read_only_mode_is_declared_to_the_page():
    cfg = Config(watches=[Watch(symbol="PEPE-USDT-SWAP", timeframe="1H")],
                 web={"enabled": True, "write_token": ""})
    db = JournalDB(":memory:")
    app = WEB.build_app(cfg, db, [], Tools(db, cfg))

    async def go():
        async with TestClient(TestServer(app)) as c:
            assert (await (await c.get("/api/config")).json())["writes"] is False
            tb = await (await c.get("/static/chart/toolbar.js")).text()
            assert "canWrite" in tb
            store = await (await c.get("/static/chart/drawings.js")).text()
            assert "readOnly" in store
            # drawings must still be fetched for display when writes are off
            assert (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).status == 200

    asyncio.run(go())
    db.close()


def test_keyboard_shortcuts_documented_on_the_page():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            main = await (await c.get("/static/chart/main.js")).text()
            assert "Delete" in main and "Escape" in main

    asyncio.run(go())
    db.close()
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: FAIL — `canWrite` not in `toolbar.js`

- [ ] **Step 3: Thread `canWrite` through the toolbar and store**

`boot()` passes `cfg.writes` into both. Disabled rail buttons get
`title="read-only — set web.write_token to draw"`.

- [ ] **Step 4: Add the shortcuts and the style picker**

`Escape` cancels an in-progress drawing and returns to `cursor`; `Delete`/`Backspace` removes the
selection. Add a small colour/width picker that appears while a drawing is selected and writes
through `store.update(id, null, style)`.

- [ ] **Step 5: Run the test to verify it passes**

Run: `python -m pytest tests/test_chart_page.py -q`
Expected: PASS (18 tests)

- [ ] **Step 6: Verify both modes in a browser**

With `web.write_token` **empty**, reload `/chart`: previously saved drawings render, the rail is
visibly disabled, dragging does nothing, and the console and network tab show no failed POST.
Then set the token, restart, and confirm drawing works again.

- [ ] **Step 7: Run the full suite and commit**

Run: `python -m pytest tests/ -q -m "not live"`
Expected: pre-existing count + all new tests, 0 failures

```bash
git add src/break_signal/journal/static/chart/ src/break_signal/journal/static/chart.html tests/test_chart_page.py
git commit -m "feat(chart): read-only degradation, keyboard shortcuts, style picker"
```

---

### Task 10 (optional cleanup): migrate `dashboard.html` to v5 and document

**Files:**
- Modify: `src/break_signal/journal/static/dashboard.html`
- Modify: `tests/test_dashboard.py`, `tests/test_dashboard_lines.py`
- Modify: `README.md`, `Claude_HANDOFF.md`

**Interfaces:** consumes nothing new; this only removes the second copy of the library.

**This task is separable and may be dropped.** Until it runs, `/` loads Lightweight Charts v4.2.0
and `/chart` loads v5.3.0. They are different page loads and never share a document, so this is
correctness-neutral — it is a maintenance cleanup, and the dashboard is live on the GCP VM.

- [ ] **Step 1: Update the dashboard's test to demand v5**

In `tests/test_dashboard.py::test_page_and_api`, change the library assertion to require
`lightweight-charts@5.3.0` and add `assert "addCandlestickSeries" not in body`.

- [ ] **Step 2: Run it to verify it fails**

Run: `python -m pytest tests/test_dashboard.py -q`
Expected: FAIL on the version assertion

- [ ] **Step 3: Migrate `dashboard.html`**

Bump the CDN URL; `addCandlestickSeries(o)` → `addSeries(LightweightCharts.CandlestickSeries, o)`;
`addLineSeries(o)` → `addSeries(LightweightCharts.LineSeries, o)` (both the trendlines and the
equity series); replace `candles.setMarkers(markers)` with a `createSeriesMarkers` handle created
once and updated via `.setMarkers(...)` on each reload.

- [ ] **Step 4: Run the dashboard tests**

Run: `python -m pytest tests/test_dashboard.py tests/test_dashboard_lines.py tests/test_dashboard_write.py -q`
Expected: PASS

- [ ] **Step 5: Verify the dashboard in a browser**

Open `/`. Expected: candles, trendlines, markers and the equity curve all render as before, with
an error-free console.

- [ ] **Step 6: Document**

Add a `/chart` section to `README.md` (what it is, the drawing tools, that drawings need
`web.write_token`) and update `Claude_HANDOFF.md`: the new page and modules, the `drawings` table,
the v5 pin and the verified-exports note, and the "drawings bypass `tools.py` deliberately"
rationale from this plan's Global Constraints.

- [ ] **Step 7: Run the full suite and commit**

Run: `python -m pytest tests/ -q -m "not live"`

```bash
git add src/break_signal/journal/static/dashboard.html tests/ README.md Claude_HANDOFF.md
git commit -m "chore(dashboard): migrate to Lightweight Charts v5.3.0; document /chart"
```
