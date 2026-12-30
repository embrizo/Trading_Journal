import asyncio
import pytest
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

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
    "/static/chart/panes.js", "/static/chart/main.js", "/static/chart/legend.js",
])
def test_modules_are_served_as_javascript(path):
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get(path)
            assert r.status == 200, path
            assert "javascript" in r.headers.get("Content-Type", "")
            # the page revalidates; its modules must too, or a release ships new
            # HTML against stale JS
            assert "no-cache" in r.headers.get("Cache-Control", ""), path
            assert "export" in await r.text()

    asyncio.run(go())
    db.close()


def test_served_modules_keep_the_v5_and_units_contract():
    """Source-text guards on the served bytes — there is no JS test harness here."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            async def text(path):
                r = await c.get(path)
                assert r.status == 200, path
                return await r.text()

            # v5 builds every series through addSeries(); the v4 helpers are gone
            panes = await text("/static/chart/panes.js")
            assert "addSeries(" in panes
            for dead in ("addCandlestickSeries", "addLineSeries", "addHistogramSeries", ".setMarkers("):
                assert dead not in panes, dead

            # candle and indicator times arrive in SECONDS — never divide them
            main = await text("/static/chart/main.js")
            for div in ("/1000", "/ 1000"):
                assert div not in main, div
            # ...while the millisecond fields cross the unit boundary in one named place
            assert "msToSec" in main
            fmt_js = await text("/static/chart/format.js")
            assert "export function msToSec" in fmt_js

            # priceDecimals mirrors Python price_decimals and PEPE cannot be
            # charted on this machine, so the client half rests on these bytes.
            # Pin the mirror's shape, not just a four-character substring: with
            # only `"0.001" in fmt`, flipping `? 3 : 4` to `? 4 : 3` ships green.
            fmt = await text("/static/chart/format.js")
            assert "Math.floor(Math.log10(price))" in fmt
            assert "price >= 0.001 && price < 1 ? 3 : 4" in fmt
            assert "Math.max(2, Math.min(12, digits - exp))" in fmt

    asyncio.run(go())
    db.close()


@pytest.mark.parametrize("path", [
    # pre-encoded so the dots survive the client: a plain "/static/../../config.py"
    # is normalised to "/config.py" before it is ever sent, and proves nothing.
    "/static/%2e%2e/%2e%2e/config.py",
    "/static/..%2f..%2fconfig.py",
    "/static/chart/%2e%2e/%2e%2e/%2e%2e/config.py",
])
def test_static_route_does_not_escape_the_static_dir(path):
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.get(URL(path, encoded=True))
            assert r.status in (403, 404), f"{path} -> {r.status}"
            # nothing from outside STATIC may come back, whatever the status
            assert "WebCfg" not in await r.text()   # a class only config.py defines

    asyncio.run(go())
    db.close()


def test_page_builds_three_panes_with_rsi_bands():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            js = await (await c.get("/static/chart/panes.js")).text()
            # price + volume + RSI; MACD gets a 4th pane created on demand in main.js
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


def test_live_poll_and_gmt7_axis_are_wired():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            panes = await (await c.get("/static/chart/panes.js")).text()
            # A — the axis and crosshair are shifted to GMT+7 at display time only.
            assert "tickMarkFormatter" in panes and "timeFormatter" in panes
            assert "TZ_OFFSET_SEC" in panes and "7 * 3600" in panes
            assert "volumeBar" in panes, "one-bar volume point reused by the live tick"
            main = await (await c.get("/static/chart/main.js")).text()
            # Option 2 — poll the lean endpoint and tick the forming bar in place.
            assert "/api/candle/latest" in main
            assert "scheduleLive" in main and "tickLive" in main
            assert "state.price.update(" in main and "state.volume.update(" in main

    asyncio.run(go())
    db.close()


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
            # attachPrimitive schedules no frame of its own in v5: the primitive
            # must ask from attached(), or every drawing adopted after a symbol
            # switch is attached and invisible — a browser-only failure nothing
            # else here can catch. Pin the call site, not just the method name.
            attached_body = base.split("attached({", 1)[-1].split("detached()", 1)[0]
            assert "requestUpdate()" in attached_body, "attached() must ask for a repaint"
            # the named ms<->s boundary; its absence means a bare *1000 crept back
            assert "secToMs" in base, "epoch seconds leave through one named helper"
            store = await (await c.get("/static/chart/drawings.js")).text()
            assert "attachPrimitive" in store and "detachPrimitive" in store
            assert "detachAll" in store and "KINDS" in store
            assert "/api/drawings" in store
            # Review Focus 3, the re-entrant half: two loads can overlap, so rows
            # a fetch started for one instrument must not be adopted onto another.
            # Pin the guard expression — load() and commit() both carry it.
            assert store.count("this._gen !== mine") == 2, "load and commit both guard"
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
            # measure must not be in the persisted registry - the DB CHECK rejects it
            assert "measure" not in store
            body = await (await c.get("/chart")).text()
            for tool in ("ray", "rect", "fib", "text", "measure"):
                assert f'data-tool="{tool}"' in body, tool

    asyncio.run(go())
    db.close()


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
            assert "read-only — set web.write_token" in tb
            store = await (await c.get("/static/chart/drawings.js")).text()
            assert "readOnly" in store
            # the flag must actually guard the write paths, not merely exist
            for fn in ("add", "update", "remove", "clear", "commit"):
                assert f"async {fn}(" in store
            for sig in ("async add(", "async update(", "async remove(", "async clear("):
                body = store.split(sig, 1)[1].split("{", 1)[1][:80]
                assert "if (this.readOnly) return false;" in body, sig
            # commit() is the live creation path — main.js calls draft() then
            # commit() and never add() — and its guard reads differently, so the
            # loop above would not have covered it.
            commit = store.split("async commit(", 1)[1].split("{", 1)[1][:120]
            assert "if (this.readOnly)" in commit and "return false;" in commit
            # one drawing's writes are serialised
            assert "_chain" in store
            # drawings must still be fetched for display when writes are off
            assert (await c.get("/api/drawings?symbol=PEPE-USDT-SWAP&tf=1H")).status == 200

    asyncio.run(go())
    db.close()


def test_chart_page_has_watchlist_levels_and_toolbar():
    """The TradingView-parity additions: a right watchlist, a support/resistance
    table, and the top-bar tool icons, each wired to real data the page loads."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            assert 'id="watchlist"' in body and 'id="wl-body"' in body
            assert 'id="levels"' in body
            for tool in ("tool-fit", "tool-shot", "tool-full"):
                assert f'id="{tool}"' in body, tool

            # the two new modules are served as JavaScript
            for mod in ("watchlist.js", "levels.js"):
                r = await c.get(f"/static/chart/{mod}")
                assert r.status == 200, mod
                assert "javascript" in r.headers.get("Content-Type", ""), mod
                assert "export" in await r.text(), mod

            main = await (await c.get("/static/chart/main.js")).text()
            assert "attachWatchlist" in main and "levelsHtml" in main
            # break glyph carries the touch count (TV's "4T"), not the internal id
            assert "${s.touches}T" in main
            # the toolbar icons do real work, not decoration
            assert "fitContent(" in main and "takeScreenshot(" in main and "requestFullscreen(" in main

            # the watchlist reuses the existing endpoint and never writes from here
            wl = await (await c.get("/static/chart/watchlist.js")).text()
            assert "/api/watchlist" in wl
            # the level table reads the snapshot the chart already loads, nothing computed
            lv = await (await c.get("/static/chart/levels.js")).text()
            assert "touches" in lv and "dist_atr" in lv

    asyncio.run(go())
    db.close()


def test_new_drawing_tools_wired_through_the_page():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            tools = ("vline", "arrow", "channel", "fibext", "fibtime",
                     "pitchfork", "gannfan", "gannbox")
            for tool in tools:
                assert f'data-tool="{tool}"' in body, tool
            for mod in tools:
                r = await c.get(f"/static/chart/primitives/{mod}.js")
                assert r.status == 200, mod
                assert "extends DrawingPrimitive" in await r.text(), mod
            store = await (await c.get("/static/chart/drawings.js")).text()
            for kind in tools:
                assert kind in store, kind

    asyncio.run(go())
    db.close()


def test_trend_line_family_and_ui_phase_a_b1_wired():
    """Phase B1 kinds (extended/hray/crossline/infoline/trendangle), the Phase A
    grouped drawing rail, and the keep/lock/clear/undo/redo controls are on the page."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            b1 = ("extended", "hray", "crossline", "infoline", "trendangle")
            for tool in b1:
                assert f'data-tool="{tool}"' in body, tool
            for mod in b1:
                r = await c.get(f"/static/chart/primitives/{mod}.js")
                assert r.status == 200, mod
                assert "extends DrawingPrimitive" in await r.text(), mod
            store = await (await c.get("/static/chart/drawings.js")).text()
            for kind in b1:
                assert kind in store, kind
            # A1: the rail is grouped into category flyouts, not one flat list
            assert "data-group-btn" in body and 'class="rgroup"' in body
            # A4: undo/redo run through a bounded history module wired into main.js
            hist = await (await c.get("/static/chart/history.js")).text()
            assert "class History" in hist and "undoStack" in hist
            main = await (await c.get("/static/chart/main.js")).text()
            assert "History(" in main and "keepDrawing" in main and "state.locked" in main

    asyncio.run(go())
    db.close()


def test_indicators_menu_and_chart_controls_wired():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            assert 'id="ind-menu"' in body
            for ind in ("ema20", "ema50", "bb", "macd"):
                assert f'data-ind="{ind}"' in body, ind
            for ctl in ("tool-magnet", "tool-log", "tool-hide",
                        "tool-keep", "tool-lock", "tool-clear", "tool-undo", "tool-redo"):
                assert f'id="{ctl}"' in body, ctl
            main = await (await c.get("/static/chart/main.js")).text()
            # every study the API now emits is consumed by the page
            for key in ("ema20", "ema50", "bb_upper", "bb_basis", "bb_lower",
                        "macd", "macd_signal", "macd_hist"):
                assert key in main, key
            assert "snapToOHLC" in main          # magnet
            assert "PriceScaleMode" in main      # log / linear
            # MACD owns a 4th pane created on enable and removed on disable
            assert "toggleMacd" in main and "addPane()" in main and "removeSeries" in main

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


def test_datepricerange_and_per_tool_color_picker_wired():
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            assert 'data-tool="datepricerange"' in body
            assert 'data-tool="measure"' in body
            r = await c.get("/static/chart/primitives/datepricerange.js")
            assert r.status == 200
            assert "no-cache" in r.headers.get("Cache-Control", "")
            assert "extends DrawingPrimitive" in await r.text()
            store = await (await c.get("/static/chart/drawings.js")).text()
            assert "datepricerange: DatePriceRange" in store
            fmt = await (await c.get("/static/chart/format.js")).text()
            assert "export function formatDuration" in fmt
            assert "export function formatVolume" in fmt
            main = await (await c.get("/static/chart/main.js")).text()
            assert 'type="color"' in main
            assert "chart_tool_styles_v1" in main
            assert "fillAlpha" in main

    asyncio.run(go())
    db.close()


def test_tradingview_left_rail_tools_wired():
    """All TradingView left-rail groups (projection, shapes, annotations),
    stickers, zoom, and bottom management controls are served and wired."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            new_kinds = (
                "longpos", "shortpos", "pricerange",
                "ellipse", "triangle", "brush", "highlighter", "path",
                "callout", "pricelabel", "arrowup", "arrowdown", "sticker",
            )
            for tool in (*new_kinds, "zoom", "measure"):
                assert f'data-tool="{tool}"' in body, tool
            for grp in ("trend", "fibgann", "projection", "shapes", "annotations"):
                assert f'data-group="{grp}"' in body, grp
            for mod in new_kinds:
                r = await c.get(f"/static/chart/primitives/{mod}.js")
                assert r.status == 200, mod
                assert "no-cache" in r.headers.get("Cache-Control", ""), mod
            store = await (await c.get("/static/chart/drawings.js")).text()
            for kind in new_kinds:
                assert f"{kind}:" in store, kind
            # Zoom works read-only (in ALWAYS)
            tb = await (await c.get("/static/chart/toolbar.js")).text()
            assert "'zoom'" in tb

    asyncio.run(go())
    db.close()


def test_expanded_tradingview_tool_groups_wired():
    """Patterns group + FibChannel, DateRange, Forecast, Circle, Arc, RotatedRect, Flag."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            assert 'data-group="patterns"' in body
            added = (
                "fibchannel", "xabcd", "abcd", "headshoulders", "elliott", "cyclelines",
                "daterange", "forecast", "circle", "arc", "rotatedrect", "flag",
            )
            for tool in added:
                assert f'data-tool="{tool}"' in body, tool
                r = await c.get(f"/static/chart/primitives/{tool}.js")
                assert r.status == 200, tool
                assert "no-cache" in r.headers.get("Cache-Control", ""), tool
            store = await (await c.get("/static/chart/drawings.js")).text()
            for kind in added:
                assert f"{kind}:" in store, kind

    asyncio.run(go())
    db.close()


def test_price_axis_plus_alert_wired():
    """TradingView-style floating `+` alert button, popover, and Alerts sidebar are wired."""
    app, db = _app()

    async def go():
        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            for el_id in ("price-plus", "alert-pop", "alerts-body", "alert-toast", "al-add-btn"):
                assert f'id="{el_id}"' in body, el_id
            r = await c.get("/static/chart/alerts.js")
            assert r.status == 200
            assert "no-cache" in r.headers.get("Cache-Control", "")
            js = await r.text()
            assert "export function attachAlerts" in js
            assert "/api/alerts" in js
            assert "createPriceLine" in js
            main = await (await c.get("/static/chart/main.js")).text()
            assert "attachAlerts(" in main

    asyncio.run(go())
    db.close()


def test_tradingview_watchlist_and_7am_gmt7_change():
    """OKX & Binance tickers compute daily change from 00:00 UTC (07:00 GMT+7),
    and /chart exposes the 4-col Watchlist + Detail Card + Alerts tab."""
    from break_signal.data import okx_rest

    app, db = _app()

    async def go():
        # Verify OKX fetch_tickers prefers sodUtc0 (00:00 UTC = 07:00 GMT+7) over open24h
        orig_get = okx_rest._get

        async def fake_get(_session, _path, _params):
            return [{"instId": "SOL-USDT-SWAP", "last": "110", "sodUtc0": "100", "open24h": "90"}]

        okx_rest._get = fake_get
        try:
            res = await okx_rest.fetch_tickers(None)  # type: ignore[arg-type]
        finally:
            okx_rest._get = orig_get
        assert res["SOL-USDT-SWAP"]["last"] == 110.0
        assert res["SOL-USDT-SWAP"]["chg"] == pytest.approx(10.0)
        assert res["SOL-USDT-SWAP"]["change24h"] == pytest.approx(10.0)
        assert res["SOL-USDT-SWAP"]["open_utc0"] == 100.0

        async with TestClient(TestServer(app)) as c:
            body = await (await c.get("/chart")).text()
            for marker in ('id="wl-detail"', 'id="wl-plus"', 'data-side-tab="wl"', 'data-side-tab="al"'):
                assert marker in body, marker
            wl = await (await c.get("/static/chart/watchlist.js")).text()
            assert "Since 07:00 GMT+7" in wl
            assert "wl-flag" in wl
            assert 'draggable="true"' in wl
            assert "action: 'reorder'" in wl

    asyncio.run(go())
    db.close()


def test_watchlist_reorder_persists_order():
    cfg = Config(watches=[Watch(symbol="SOL-USDT-SWAP", timeframe="1D")],
                 web={"enabled": True, "write_token": "tok"})
    db = JournalDB(":memory:")
    app = WEB.build_app(cfg, db, [], Tools(db, cfg))
    for s in ("BTC-USDT-SWAP", "ETH-USDT-SWAP", "SOL-USDT-SWAP"):
        db.watchlist_add(s)

    async def go():
        async with TestClient(TestServer(app)) as c:
            r = await c.post("/api/watchlist", json={
                "action": "reorder",
                "symbols": ["SOL-USDT-SWAP", "BTC-USDT-SWAP", "ETH-USDT-SWAP"],
            }, headers={"X-Journal-Token": "tok"})
            assert r.status == 200, await r.text()
            assert (await r.json())["symbols"] == ["SOL-USDT-SWAP", "BTC-USDT-SWAP", "ETH-USDT-SWAP"]
            wl = await (await c.get("/api/watchlist")).json()
            assert wl["symbols"] == ["SOL-USDT-SWAP", "BTC-USDT-SWAP", "ETH-USDT-SWAP"]

    asyncio.run(go())
    db.close()
