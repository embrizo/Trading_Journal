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
