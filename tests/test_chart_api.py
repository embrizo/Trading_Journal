import asyncio, json
import pytest
from aiohttp.test_utils import TestClient, TestServer

from break_signal.config import Config, Watch, bar_seconds, canon_tf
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


def test_canon_tf_round_trips_known_bars_and_rejects_the_rest():
    # Hour/day/week bars fold either case: "1h" and "1H" must not address two
    # different drawings rows, and "1h" is what a user hand-types into the URL.
    for canonical in ("1H", "2H", "4H", "6H", "12H", "1D", "2D", "3D", "1W"):
        assert canon_tf(canonical) == canonical
        assert canon_tf(canonical.lower()) == canonical
        assert canon_tf(f"  {canonical.lower()} ") == canonical
    # Minute bars keep OKX's lower-case "m" on purpose: "1M"/"3M" are OKX
    # *monthly* bars this table does not cover, so upper-case M must stay
    # unknown rather than silently resolving to minutes.
    for canonical in ("1m", "3m", "5m", "15m", "30m"):
        assert canon_tf(canonical) == canonical
    for unknown in ("1M", "3M", "15M", "7s", "bogus", "", "   ", None):
        assert canon_tf(unknown) is None, unknown
        with pytest.raises(ValueError):
            bar_seconds(unknown)


def test_api_chart_rejects_an_unknown_timeframe_with_400_not_500(monkeypatch):
    """Review Focus 2: snapshot_from_candles reaches bar_seconds() outside the
    fetch's try/except, so an unknown bar used to be a 500 with a traceback."""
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
            for tf in ("1M", "3M", "bogus"):
                r = await c.get(f"/api/chart?symbol=SOL&tf={tf}")
                assert r.status == 400, f"{tf} -> {r.status}"
                assert tf in (await r.json())["error"]
            # a lower-case bar the page offers still charts, canonicalised
            r = await c.get("/api/chart?symbol=SOL&tf=1d")
            assert r.status == 200 and (await r.json())["tf"] == "1D"

    asyncio.run(go())
    db.close()


def test_indicator_series_shape_and_warmup():
    candles = descending_resistance()
    out = indicator_series(candles)
    assert set(out) == {"rsi14", "rsi_sma14", "vol_sma20",
                        "ema20", "ema50", "bb_basis", "bb_upper", "bb_lower",
                        "macd", "macd_signal", "macd_hist"}
    for key, series in out.items():
        times = [p["time"] for p in series]
        assert times == sorted(times), f"{key} not ascending"
        assert all(isinstance(p["time"], int) for p in series), f"{key} time must be int seconds"
        assert all(p["value"] == p["value"] for p in series), f"{key} leaked NaN"
        assert all(abs(p["value"]) != float("inf") for p in series), f"{key} leaked inf"
    # RSI needs 14 bars and its SMA another 13 on top, so the MA starts exactly
    # 13 bars later. Ruling 11 replaced sma(rsi14, 14) — which one NaN poisons
    # end to end — with a hand-rolled tail average plus a re-pad, and this is the
    # only guard on that arithmetic: a window shortened or shifted by a bar would
    # still satisfy a bare "starts strictly later".
    rsi_times = [p["time"] for p in out["rsi14"]]
    assert rsi_times.index(out["rsi_sma14"][0]["time"]) == 13
    assert len(out["rsi_sma14"]) == len(out["rsi14"]) - 13
    assert [p["time"] for p in out["rsi_sma14"]] == rsi_times[13:]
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


def test_api_candle_latest_is_ohlc_only(monkeypatch):
    """The /chart live poll: the last few candles, no indicators / snapshot /
    signals, and an unknown timeframe is a 400 like /api/chart."""
    cfg = Config(watches=[Watch(symbol="SOL-USDT-SWAP", timeframe="1D")], web={"enabled": True})
    db = JournalDB(":memory:")
    tools = Tools(db, cfg)
    candles = descending_resistance()

    seen = {}

    class _Rest:
        async def fetch_candles(self, session, symbol, tf, bars):
            seen["bars"] = bars
            return candles

    monkeypatch.setattr(WEB, "_chart_rest", lambda exchange: _Rest(), raising=True)
    app = WEB.build_app(cfg, db, [], tools)

    async def go():
        async with TestClient(TestServer(app)) as c:
            d = await (await c.get("/api/candle/latest?symbol=SOL&tf=1d")).json()
            assert d["tf"] == "1D"                       # lower-case bar canonicalised
            assert d["candles"] and d["candles"][0]["time"] <= d["candles"][-1]["time"]
            assert {"time", "open", "high", "low", "close", "volume"} <= set(d["candles"][0])
            # Lean payload: none of /api/chart's heavy blocks.
            for k in ("indicators", "snapshot", "signals", "trades", "params"):
                assert k not in d, k
            assert seen["bars"] == 3                     # just the forming bar + a little context
            r = await c.get("/api/candle/latest?symbol=SOL&tf=bogus")
            assert r.status == 400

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
