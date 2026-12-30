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


_P1 = [{"ts": 1700000000000, "price": 0.0000035}]
_P2 = PTS
_P3 = [{"ts": 1700000000000, "price": 0.0000035},
       {"ts": 1700003600000, "price": 0.0000036},
       {"ts": 1700000000000, "price": 0.0000033}]


@pytest.mark.parametrize("kind, pts", [
    ("vline", _P1),
    ("arrow", _P2),
    ("channel", _P3),
    # Fib/Gann tools added with the v5 migration
    ("fibext", _P3),
    ("fibtime", _P2),
    ("pitchfork", _P3),
    ("gannfan", _P2),
    ("gannbox", _P2),
    # Trend-line family added with the v6 migration (/chart Phase B1)
    ("extended", _P2),
    ("hray", _P1),
    ("crossline", _P1),
    ("infoline", _P2),
    ("trendangle", _P2),
])
def test_new_drawing_kinds_are_accepted_and_round_trip(kind, pts):
    """The added kinds (v4: vline/arrow/channel; v5: fib*/gann*; v6: trend-line
    family) must be allowed by both the handler and the DB CHECK, or the page
    could draw what it cannot save."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            hdr = {"X-Journal-Token": TOKEN}
            r = await c.post("/api/drawings", json={"action": "add", "symbol": "PEPE-USDT-SWAP",
                                                    "tf": "1H", "kind": kind, "points": pts}, headers=hdr)
            assert r.status == 200, kind
            d = await (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).json()
            assert d["drawings"][0]["kind"] == kind
            assert d["drawings"][0]["points"] == pts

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
    ({"action": "add", "symbol": None, "tf": "1H", "kind": "hline",
      "points": [{"ts": 1, "price": 2}]}, "symbol"),
    ({"action": "add", "symbol": "PEPE-USDT-SWAP", "tf": None, "kind": "hline",
      "points": [{"ts": 1, "price": 2}]}, "tf"),
    ({"action": "update", "id": 1}, "points"),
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


def test_alias_symbol_is_stored_canonical_and_visible_everywhere():
    cfg = Config(watches=[Watch(symbol="PEPE-USDT-SWAP", timeframe="1H")],
                 web={"enabled": True, "write_token": TOKEN},
                 journal={"symbol_aliases": {"PEPE": "PEPE-USDT-SWAP"}})
    db = JournalDB(":memory:")
    tools = Tools(db, cfg)
    app = WEB.build_app(cfg, db, [], tools)

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.post("/api/drawings", json={"action": "add", "symbol": "pepe", "tf": "1H",
                                                    "kind": "hline", "points": [{"ts": 1, "price": 2}]},
                             headers={"X-Journal-Token": TOKEN})
            assert r.status == 200
            for sym in ("PEPE", "pepe", "PEPE-USDT-SWAP"):
                d = await (await c.get(f"/api/drawings?symbol={sym}&tf=1H")).json()
                assert d["symbol"] == "PEPE-USDT-SWAP" and len(d["drawings"]) == 1
            assert tools.drawings("PEPE", "1H")["n"] == 1

    asyncio.run(go())
    db.close()


def test_timeframe_is_stored_canonical_so_one_spelling_cannot_split_the_key():
    """`tf` is the other half of the (symbol, tf) key the alias test above pins.

    The rail is labelled 1h/4h/D, so a hand-typed `?tf=1h` is what a linkable
    chart receives; without canonicalisation it stored a second, invisible set of
    drawings that `journal_drawings(symbol, "1H")` could never see.
    """
    cfg = Config(watches=[Watch(symbol="SOL-USDT-SWAP", timeframe="1D")],
                 web={"enabled": True, "write_token": TOKEN})
    db = JournalDB(":memory:")
    tools = Tools(db, cfg)
    app = WEB.build_app(cfg, db, [], tools)

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.post("/api/drawings", json={"action": "add", "symbol": "sol", "tf": "1h",
                                                    "kind": "hline", "points": [{"ts": 1, "price": 2}]},
                             headers={"X-Journal-Token": TOKEN})
            assert r.status == 200
            for tf in ("1h", "1H", " 1H "):
                d = await (await c.get(f"/api/drawings?symbol=SOL&tf={tf.strip()}")).json()
                assert d["tf"] == "1H" and len(d["drawings"]) == 1, tf
            # the coach's read path sees it under the canonical spelling too
            assert tools.drawings("SOL", "1H")["n"] == 1
            # and a timeframe nothing knows still addresses its own rows
            await c.post("/api/drawings", json={"action": "add", "symbol": "SOL", "tf": "2W",
                                                "kind": "hline", "points": [{"ts": 1, "price": 3}]},
                         headers={"X-Journal-Token": TOKEN})
            d = await (await c.get("/api/drawings?symbol=SOL&tf=2W")).json()
            assert len(d["drawings"]) == 1

    asyncio.run(go())
    db.close()


def test_datepricerange_and_custom_style_roundtrip():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            # 2 points + custom color / width / fillAlpha
            r = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "datepricerange", "points": PTS,
                "style": {"color": "#2962ff", "width": 2, "fillAlpha": 0.25},
            }, headers={"X-Journal-Token": TOKEN})
            assert r.status == 200, await r.text()
            data = await r.json()
            did = data["id"]
            row = data["drawings"][0]
            assert row["kind"] == "datepricerange"
            assert row["style"] == {"color": "#2962ff", "width": 2, "fillAlpha": 0.25}

            # wrong arity (1 point) must be rejected
            bad = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "datepricerange", "points": [PTS[0]],
            }, headers={"X-Journal-Token": TOKEN})
            assert bad.status == 400

            # updating style on rect or datepricerange persists
            u = await c.post("/api/drawings", json={
                "action": "update", "id": did,
                "style": {"color": "#f472b6", "width": 3, "fillAlpha": 0.4},
            }, headers={"X-Journal-Token": TOKEN})
            assert u.status == 200
            assert (await u.json())["drawings"][0]["style"]["color"] == "#f472b6"

    asyncio.run(go())
    db.close()


def test_tv_rail_kinds_fixed_and_variable_arity():
    app, db = _app()
    pts3 = [{"ts": 1000, "price": 100.0}, {"ts": 2000, "price": 120.0}, {"ts": 2000, "price": 90.0}]
    pts5 = [{"ts": 1000 + i * 100, "price": 100.0 + i} for i in range(5)]

    async def go():
        async with TestClient(TestServer(app)) as c:
            # 3-anchor longpos
            r = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "longpos", "points": pts3,
            }, headers={"X-Journal-Token": TOKEN})
            assert r.status == 200, await r.text()

            # Variable-length brush (5 points ok, 1 point rejected)
            r = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "brush", "points": pts5, "style": {"color": "#e9c46a", "width": 2},
            }, headers={"X-Journal-Token": TOKEN})
            assert r.status == 200, await r.text()
            bad = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "brush", "points": [pts5[0]],
            }, headers={"X-Journal-Token": TOKEN})
            assert bad.status == 400

            # 1-anchor sticker with emoji icon
            r = await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1D",
                "kind": "sticker", "points": [pts3[0]], "style": {"icon": "🚀"},
            }, headers={"X-Journal-Token": TOKEN})
            assert r.status == 200, await r.text()
            rows = (await r.json())["drawings"]
            assert any(x["kind"] == "sticker" and x["style"]["icon"] == "🚀" for x in rows)

    asyncio.run(go())
    db.close()


def test_cross_timeframe_drawings_shared_per_symbol():
    """Omitting `tf` on GET /api/drawings (or clear) spans every timeframe of a symbol,
    so a line drawn on 4H stays visible on 1H and 1D like TradingView."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "4H",
                "kind": "trendline", "points": PTS,
            }, headers={"X-Journal-Token": TOKEN})
            await c.post("/api/drawings", json={
                "action": "add", "symbol": "SOL-USDT-SWAP", "tf": "1H",
                "kind": "hline", "points": [PTS[0]],
            }, headers={"X-Journal-Token": TOKEN})
            await c.post("/api/drawings", json={
                "action": "add", "symbol": "BTC-USDT-SWAP", "tf": "4H",
                "kind": "hline", "points": [PTS[0]],
            }, headers={"X-Journal-Token": TOKEN})

            # Omitting tf returns drawings from both 4H and 1H on SOL, not BTC
            all_sol = await (await c.get("/api/drawings?symbol=SOL-USDT-SWAP")).json()
            assert len(all_sol["drawings"]) == 2
            assert {d["tf"] for d in all_sol["drawings"]} == {"4H", "1H"}

            # Explicit tf filter still works for callers that want one timeframe
            only_4h = await (await c.get("/api/drawings?symbol=SOL-USDT-SWAP&tf=4H")).json()
            assert len(only_4h["drawings"]) == 1

            # Clear without tf removes all SOL drawings across TFs, leaves BTC intact
            clr = await c.post("/api/drawings", json={
                "action": "clear", "symbol": "SOL-USDT-SWAP",
            }, headers={"X-Journal-Token": TOKEN})
            assert clr.status == 200
            assert (await (await c.get("/api/drawings?symbol=SOL-USDT-SWAP")).json())["drawings"] == []
            assert len((await (await c.get("/api/drawings?symbol=BTC-USDT-SWAP")).json())["drawings"]) == 1

    asyncio.run(go())
    db.close()
