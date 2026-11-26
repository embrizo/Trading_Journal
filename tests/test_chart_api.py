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

    monkeypatch.setattr(WEB, "_chart_rest", lambda exchange: _Rest(), raising=True)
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
            assert conf["exchange"] == "okx"          # header reads "... OKX"

    asyncio.run(go())
    db.close()


@pytest.mark.parametrize("price,expected_decimals", [
    (231.5, 2), (45.67, 3), (2.5, 4), (0.7109, 4),
    (0.064, 5), (0.006416, 6), (0.00035468, 8),
    (0.0000035468, 10),      # PEPE - the reference symbol; 8 dp would read 0.00000355
    (0.00000000123, 12),
])
def test_price_decimals_keeps_five_significant_digits(price, expected_decimals):
    from break_signal.journal.tools import price_decimals
    d = price_decimals(price)
    assert d == expected_decimals
    assert f"%.{d}f" % price != f"%.{d}f" % 0.0        # never collapses to zero
    assert float(f"%.{d}f" % price) == pytest.approx(price, rel=1e-4)
