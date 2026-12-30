"""One aiohttp server for the journal's HTTP surface.

- ``/``                 dashboard (Lightweight Charts): candles, live trendlines,
                        alert and trade markers, stats, memories
- ``/api/...``          JSON the dashboard reads (also handy for scripts)
- ``/api/do``           write commands from the page — only when
                        ``web.write_token`` is set, and only with that token
- ``/pine/<secret>``    TradingView webhook (see ``webhook.py``)
- ``/health``

Reads have NO auth — the dashboard is meant for the LAN. Do not port-forward it;
only the webhook path is safe to expose, and only because of its secret. Writes
are refused unless ``web.write_token`` is configured and sent as
``X-Journal-Token``, so the default install stays read-only.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import sqlite3
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..config import canon_tf
from . import analytics, memory
from .db import JournalDB
from .tools import Tools, json_safe, trade_dict

if TYPE_CHECKING:
    from ..config import Config

log = logging.getLogger(__name__)
STATIC = Path(__file__).parent / "static"

_PARAM_FIELDS = ("pivot_len", "pivot_len_fine", "max_pivots", "max_age", "look_max", "min_bars",
                 "min_touches", "max_violations", "atr_valid", "atr_touch", "max_dist", "max_lines",
                 "atr_break", "vol_mult", "body_min")


def _params_dict(params: Any) -> dict:
    """The engine params the chart's badge shows (same numbers as the Pine badge)."""
    return {k: getattr(params, k) for k in _PARAM_FIELDS}


def _canon_or_raw(tf: Any) -> str:
    """A timeframe canonicalised for storage, or what was typed if it is unknown.

    ``tf`` is half of the ``drawings`` composite key, so ``1h`` and ``1H`` must
    not address two different rows — the same canonicalisation ``_sym`` gives the
    other half. An unknown bar passes through unchanged rather than 400-ing: the
    table accepts any text and a row stored under an exotic timeframe must stay
    reachable. Only ``/api/chart``, which has to call ``bar_seconds``, rejects.
    """
    raw = str(tf or "").strip()
    return canon_tf(raw) or raw


def _chart_rest(exchange: str):
    """The exchange REST client for /api/chart; module-level so tests can substitute it."""
    from ..data import rest as data_rest
    return data_rest(exchange)


def build_app(cfg: "Config", db: JournalDB, notifiers: list[Any], tools: Tools | None = None,
              feed: Any | None = None):
    from aiohttp import web

    tools = tools or Tools(db, cfg)
    app = web.Application()

    async def health(_req):
        return web.json_response({"ok": True,
                                  "signals": db.conn.execute("SELECT COUNT(*) FROM signals").fetchone()[0],
                                  "trades": db.conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0]})

    app.router.add_get("/health", health)

    if cfg.webhook.enabled and cfg.webhook.secret:
        from .webhook import make_pine_handler
        app.router.add_post("/pine/{secret}", make_pine_handler(cfg, db, notifiers))

    if cfg.web.enabled and cfg.web.dashboard:
        _add_dashboard(app, cfg, db, tools, feed)
    return app


def _add_dashboard(app, cfg: "Config", db: JournalDB, tools: Tools, feed: Any | None = None) -> None:
    from aiohttp import web

    def _int(req, name, default):
        try:
            return int(req.query.get(name, default))
        except ValueError:
            return default

    def respond(data, status: int = 200):
        # Every payload goes through json_safe: Python's json module would happily
        # emit `Infinity`/`NaN`, which browsers refuse to parse.
        return web.json_response(json_safe(data), status=status)

    async def index(_req):
        # The page is small and changes with every release, so let the browser
        # revalidate instead of caching it: otherwise an updated dashboard keeps
        # serving the old UI until someone thinks to hard-refresh. FileResponse
        # still sets Last-Modified/ETag, so an unchanged page costs a 304.
        return web.FileResponse(STATIC / "dashboard.html",
                                headers={"Cache-Control": "no-cache"})

    async def chart_page(_req):
        # Same revalidate reasoning as `index` above: the shell is tiny and its
        # ES modules change with every release, so never let it stick in a cache.
        return web.FileResponse(STATIC / "chart.html",
                                headers={"Cache-Control": "no-cache"})

    async def api_config(_req):
        # Collect symbols already in the journal for the symbol picker suggestions
        try:
            db_syms = [r[0] for r in db.conn.execute(
                "SELECT DISTINCT symbol FROM trades "
                "UNION SELECT DISTINCT symbol FROM signals"
            ).fetchall()]
        except Exception:
            db_syms = []
        return respond({
            "watches": [{"symbol": w.symbol, "tf": w.timeframe} for w in cfg.watches],
            "aliases": cfg.journal.symbol_aliases,
            "db_symbols": db_syms,
            "writes": bool(cfg.web.write_token),   # the page hides its command bar without this
            "params": _params_dict(tools.params),
            "exchange": cfg.exchange,
            "help": HELP,
        })

    async def api_summary(_req):
        trades = db.list_trades()
        since30 = analytics.period_to_since("30d")
        return respond({
            "all_time": analytics.summarize(trades),
            "last_30d": analytics.summarize([t for t in trades if (t.opened_ts or 0) >= (since30 or 0)]),
            "tag_stats_entry": analytics.tag_stats(trades, "ENTRY"),
            "by_tf": analytics.feature_stats(trades)["tf"],
            "open_trades": [trade_dict(t) for t in trades if t.status == "OPEN"],
            "equity_curve": analytics.equity_curve(trades),
            "memories": memory.list_memories(db),
        })

    async def api_trades(req):
        return respond(tools.search_trades(
            symbol=req.query.get("symbol") or None, tf=req.query.get("tf") or None,
            status=req.query.get("status") or None, limit=_int(req, "limit", 50)))

    async def api_signals(req):
        return respond(tools.recent_signals(
            req.query.get("symbol") or None, req.query.get("tf") or None,
            req.query.get("source") or None, _int(req, "limit", 50)))

    async def api_chart(req):
        """Candles + engine lines + markers for one (symbol, tf). Needs the exchange."""
        symbol = tools._sym(req.query.get("symbol", "SOL"))
        raw_tf = req.query.get("tf", "1D")
        # snapshot_from_candles reaches bar_seconds(tf), which raises on a bar the
        # table does not know ("1M", a typo) — and it runs outside the fetch's
        # try/except, so without this check the page would get a 500 traceback.
        tf = canon_tf(raw_tf)
        if tf is None:
            return respond({"symbol": symbol, "tf": raw_tf,
                            "error": f"unknown timeframe '{raw_tf}' — try 1H, 4H or 1D"},
                           status=400)
        bars = min(_int(req, "bars", 300), 1000)
        try:
            import aiohttp
            async with aiohttp.ClientSession() as session:
                candles = await _chart_rest(cfg.exchange).fetch_candles(session, symbol, tf, bars)
        except Exception as e:  # noqa: BLE001
            return respond({"symbol": symbol, "tf": tf,
                            "error": f"{cfg.exchange.upper()} fetch failed: {e.__class__.__name__}: {e}"},
                           status=502)
        from .tools import indicator_series, snapshot_from_candles
        snap = snapshot_from_candles(symbol, tf, candles, tools.params)
        ohlc = [{"time": int(candles.ts[i]) // 1000, "open": float(candles.open[i]), "high": float(candles.high[i]),
                 "low": float(candles.low[i]), "close": float(candles.close[i]), "volume": float(candles.volume[i])}
                for i in range(len(candles))]
        first_ts = int(candles.ts[0])
        signals = [s.to_dict() for s in db.list_signals(symbol=symbol, tf=tf, since=first_ts, limit=500)]
        trades = [trade_dict(t) for t in db.list_trades(symbol=symbol, tf=tf, since=first_ts)]
        return respond({"symbol": symbol, "tf": tf, "candles": ohlc, "snapshot": snap,
                        "signals": signals, "trades": trades,
                        "indicators": indicator_series(candles),
                        "params": _params_dict(tools.params)})

    async def api_candle_latest(req):
        """The last few candles for (symbol, tf) — the /chart live poll. Mirrors
        api_chart's REST fetch but returns only OHLC (no indicators, snapshot,
        signals or trades), so the page can tick the forming bar cheaply. The
        exchange's own last element is the still-forming candle, which is what
        makes the chart move between reloads."""
        symbol = tools._sym(req.query.get("symbol", "SOL"))
        tf = canon_tf(req.query.get("tf", "1D"))
        if tf is None:
            return respond({"symbol": symbol, "tf": req.query.get("tf", ""),
                            "error": "unknown timeframe"}, status=400)
        try:
            import aiohttp
            async with aiohttp.ClientSession() as session:
                # Three bars covers the forming candle plus the one that just
                # closed, so a bar rollover between polls is never missed.
                candles = await _chart_rest(cfg.exchange).fetch_candles(session, symbol, tf, 3)
        except Exception as e:  # noqa: BLE001
            return respond({"symbol": symbol, "tf": tf,
                            "error": f"{cfg.exchange.upper()} fetch failed: {e.__class__.__name__}: {e}"},
                           status=502)
        ohlc = [{"time": int(candles.ts[i]) // 1000, "open": float(candles.open[i]), "high": float(candles.high[i]),
                 "low": float(candles.low[i]), "close": float(candles.close[i]), "volume": float(candles.volume[i])}
                for i in range(len(candles))]
        return respond({"symbol": symbol, "tf": tf, "candles": ohlc})

    async def api_watchlist(_req):
        """The editable live-price list: symbols, their cached prices, and alerts."""
        prices = feed.prices if feed is not None else {}
        updated = feed.updated_ts if feed is not None else None
        return respond({
            "symbols": db.watchlist_all(),
            "prices": prices,
            "updated": updated,
            "alerts": db.alerts_all(),
            "poll_seconds": cfg.web.watchlist_poll_seconds,
        })

    async def api_drawings(req):
        """What was drawn on /chart for a symbol (all timeframes when `tf` is
        omitted or 'all', or scoped to one `tf` when provided). Read-only."""
        symbol = req.query.get("symbol", "").strip()
        symbol = tools._sym(symbol) if symbol else ""
        raw_tf = req.query.get("tf", "").strip()
        if not symbol:
            return respond({"error": "symbol required"}, status=400)
        if not raw_tf or raw_tf.lower() in ("all", "*"):
            return respond({"symbol": symbol, "tf": "ALL", "drawings": db.drawings_for(symbol, None)})
        tf = _canon_or_raw(raw_tf)
        return respond({"symbol": symbol, "tf": tf, "drawings": db.drawings_for(symbol, tf)})

    app.router.add_get("/", index)
    app.router.add_get("/chart", chart_page)
    app.router.add_get("/api/config", api_config)
    app.router.add_get("/api/summary", api_summary)
    app.router.add_get("/api/trades", api_trades)
    app.router.add_get("/api/signals", api_signals)
    app.router.add_get("/api/chart", api_chart)
    app.router.add_get("/api/candle/latest", api_candle_latest)
    app.router.add_get("/api/watchlist", api_watchlist)
    app.router.add_get("/api/drawings", api_drawings)
    # /chart's ES modules, served as-is (no build step). show_index and
    # follow_symlinks stay off so nothing outside STATIC is reachable.
    app.router.add_static("/static/", STATIC, show_index=False, follow_symlinks=False)

    async def static_no_cache(request, response):
        # add_static sends only ETag/Last-Modified, which lets a browser cache a
        # module heuristically: after a release /chart would revalidate while its
        # JS silently did not, loading the new page against stale modules. Same
        # revalidate rule as `index` and `chart_page`, applied to their assets.
        if request.path.startswith("/static/"):
            response.headers.setdefault("Cache-Control", "no-cache")

    app.on_response_prepare.append(static_no_cache)
    if cfg.web.write_token:
        app.router.add_post("/api/do", _make_write_handler(cfg, tools, respond))
        app.router.add_post("/api/watchlist", _make_watchlist_handler(cfg, db, respond))
        app.router.add_post("/api/alerts", _make_alerts_handler(cfg, db, respond))
        app.router.add_post("/api/drawings", _make_drawings_handler(cfg, db, tools, respond))
        log.info("web: writes enabled at /api/do, /api/watchlist, /api/alerts, /api/drawings "
                 "(token required)")


HELP = """add <SYM> [<tf>] long|short <entry> [sl x] [tp x] [size x] [risk x[%]] [#tags] [-- reason]
close <id> <exit> [win|loss|be] [#tags] [reason]
skip <signal_id> [reason]
event <id> <type> [k=v ...]        type: sl_moved | tp_moved | partial_close | added | note
sl <id> <new_price>                logs an sl_moved event; never overwrites the initial stop
tag <id> [exit] #tag [#tag ...]
note <id> <text>"""


def _make_write_handler(cfg: "Config", tools: Tools, respond):
    """POST /api/do {"cmd": "..."} — the CLI's one-line syntax from the browser.

    Everything goes through ``Tools``, so rule checks, auto-linking and context
    copying behave exactly as they do in the CLI, the bot and the MCP server.
    """
    import hmac

    from aiohttp import web

    from .parser import ParseError

    token = cfg.web.write_token

    def _id(word: str) -> int:
        return int(word.lstrip("#"))

    def run(cmd: str) -> dict:
        verb, _, rest = cmd.strip().partition(" ")
        verb, rest = verb.lower(), rest.strip()
        if verb in ("help", "?", ""):
            return {"message": HELP}
        if verb == "add":
            out = tools.add_trade_line(rest)
            t = out["trade"]
            msg = f"logged #{t['id']} {t['symbol']} {t['direction']} @ {t['entry_price']}"
            if out.get("auto_linked_signal"):
                msg += f" (linked to alert #{out['auto_linked_signal']})"
            return {"message": msg, **out}
        if verb == "close":
            out = tools.close_trade_line(rest)
            t = out["trade"]
            msg = f"closed #{t['id']} {t['outcome'] or '-'} R={t['r_multiple'] if t['r_multiple'] is not None else '-'}"
            if out.get("outcome_note"):
                msg += f" — {out['outcome_note']}"
            return {"message": msg, **out}
        if verb == "skip":
            sid, _, reason = rest.partition(" ")
            out = tools.skip_signal(_id(sid), reason=reason.strip() or None)
            return {"message": f"recorded a pass on alert #{_id(sid)}", **out}
        if verb == "event":
            tid, _, tail = rest.partition(" ")
            etype, _, kvs = tail.strip().partition(" ")
            data: dict[str, Any] = {}
            for kv in kvs.split():
                k, _, v = kv.partition("=")
                try:
                    data[k] = float(v)
                except ValueError:
                    data[k] = v
            out = tools.add_event(_id(tid), etype, data)
            return {"message": f"event {etype} on #{_id(tid)}", **out}
        if verb == "sl":
            tid, _, price = rest.partition(" ")
            trade = tools.db.get_trade(_id(tid))
            if trade is None:
                raise KeyError(f"no trade #{_id(tid)}")
            # `from` is where the stop last was: the newest sl_moved, else the initial stop.
            moves = [e for e in trade.events if e.type == "sl_moved"]
            prev = moves[-1].data.get("to") if moves else trade.sl_price
            data = {"to": float(price)}
            if prev is not None:
                data["from"] = prev
            out = tools.add_event(trade.id, "sl_moved", data)
            return {"message": f"stop on #{trade.id} moved to {float(price)} "
                               f"(initial stop {trade.sl_price} kept — R uses initial risk)", **out}
        if verb == "tag":
            tid, _, tail = rest.partition(" ")
            words = tail.split()
            phase = "EXIT" if words and words[0].lower() == "exit" else "ENTRY"
            tags = [w.lstrip("#").replace("_", " ") for w in words if w.startswith("#")]
            if not tags:
                raise ValueError("no #tags given")
            out = tools.tag_trade(_id(tid), tags, phase)
            return {"message": f"tagged #{_id(tid)} {phase.lower()}: {', '.join(tags)}", **out}
        if verb == "note":
            tid, _, text = rest.partition(" ")
            if not text.strip():
                raise ValueError("no note text")
            out = tools.update_trade(_id(tid), notes=text.strip())
            return {"message": f"note saved on #{_id(tid)}", **out}
        raise ValueError(f"unknown command {verb!r}")

    async def do(req):
        sent = req.headers.get("X-Journal-Token", "")
        if not hmac.compare_digest(sent, token):
            log.warning("web: /api/do rejected (bad token) from %s", req.remote)
            return respond({"error": "forbidden — wrong or missing X-Journal-Token"}, status=403)
        body = await req.text()
        if len(body) > 8_000:
            return respond({"error": "body too large"}, status=413)
        try:
            cmd = (json.loads(body or "{}") or {}).get("cmd", "")
        except json.JSONDecodeError:
            return respond({"error": "body must be JSON {\"cmd\": \"...\"}"}, status=400)
        if not isinstance(cmd, str):
            return respond({"error": "cmd must be a string"}, status=400)
        try:
            out = run(cmd)
        except (ParseError, ValueError, KeyError, TypeError, sqlite3.IntegrityError) as e:
            msg = e.args[0] if isinstance(e, KeyError) and e.args else f"{e}"
            log.info("web: /api/do rejected %r — %s", cmd[:80], msg)
            return respond({"error": str(msg), "help": HELP}, status=400)
        log.info("web: /api/do %r", cmd[:80])
        return respond({"ok": True, **out})

    return do


def _bad_token(req, token: str) -> bool:
    import hmac
    return not hmac.compare_digest(req.headers.get("X-Journal-Token", ""), token)


def _make_watchlist_handler(cfg: "Config", db: JournalDB, respond):
    """POST /api/watchlist {"action": "add"|"remove"|"reorder", ...} (token)."""
    token = cfg.web.write_token

    async def handler(req):
        if _bad_token(req, token):
            return respond({"error": "forbidden — wrong or missing X-Journal-Token"}, status=403)
        try:
            body = json.loads(await req.text() or "{}") or {}
        except json.JSONDecodeError:
            return respond({"error": "body must be JSON"}, status=400)
        action = str(body.get("action", "")).lower()
        if action == "reorder":
            syms = body.get("symbols")
            if not isinstance(syms, list) or not all(isinstance(s, str) for s in syms):
                return respond({"error": "symbols must be a list of strings"}, status=400)
            cleaned = [s.strip().upper() for s in syms if s.strip()]
            ordered = db.watchlist_reorder(cleaned)
            log.info("web: watchlist reorder (%d symbols)", len(ordered))
            return respond({"ok": True, "symbols": ordered})
        symbol = str(body.get("symbol", "")).strip().upper()
        if not symbol:
            return respond({"error": "symbol required"}, status=400)
        if action == "add":
            db.watchlist_add(symbol)
        elif action == "remove":
            db.watchlist_remove(symbol)
        else:
            return respond({"error": "action must be add|remove|reorder"}, status=400)
        log.info("web: watchlist %s %s", action, symbol)
        return respond({"ok": True, "symbols": db.watchlist_all()})

    return handler


def _make_alerts_handler(cfg: "Config", db: JournalDB, respond):
    """POST /api/alerts — add / remove / toggle a one-shot price alert (token)."""
    token = cfg.web.write_token

    async def handler(req):
        if _bad_token(req, token):
            return respond({"error": "forbidden — wrong or missing X-Journal-Token"}, status=403)
        try:
            body = json.loads(await req.text() or "{}") or {}
        except json.JSONDecodeError:
            return respond({"error": "body must be JSON"}, status=400)
        action = str(body.get("action", "")).lower()
        try:
            if action == "add":
                symbol = str(body.get("symbol", "")).strip().upper()
                if not symbol:
                    return respond({"error": "symbol required"}, status=400)
                op = str(body.get("op", "")).strip()
                price = float(body.get("price"))
                note = str(body.get("note", "")).strip() or None
                aid = db.alert_add(symbol, op, price, note)
                msg = f"alert #{aid}: {symbol} {op} {price:g}"
            elif action == "remove":
                db.alert_remove(int(body["id"]))
                msg = f"removed alert #{int(body['id'])}"
            elif action == "toggle":
                active = bool(body.get("active", True))
                db.alert_set_active(int(body["id"]), active)
                msg = f"alert #{int(body['id'])} {'armed' if active else 'disabled'}"
            else:
                return respond({"error": "action must be add|remove|toggle"}, status=400)
        except (KeyError, TypeError, ValueError) as e:
            return respond({"error": f"bad request: {e}"}, status=400)
        log.info("web: alerts %s", msg)
        return respond({"ok": True, "message": msg, "alerts": db.alerts_all()})

    return handler


# Anchors each kind needs — the authoritative count the JS primitives' static
# POINTS getters also use. None means variable-length (>= 2 points, e.g. freehand
# brush/highlighter or multi-vertex path).
_KIND_POINTS: dict[str, int | None] = {
    "trendline": 2, "hline": 1, "ray": 2, "rect": 2, "fib": 2, "text": 1,
    "vline": 1, "arrow": 2, "channel": 3, "fibext": 3, "fibtime": 2,
    "pitchfork": 3, "gannfan": 2, "gannbox": 2, "extended": 2, "hray": 1,
    "crossline": 1, "infoline": 2, "trendangle": 2, "datepricerange": 2,
    "longpos": 3, "shortpos": 3, "pricerange": 2,
    "ellipse": 2, "triangle": 3, "brush": None, "highlighter": None, "path": None,
    "callout": 2, "pricelabel": 1, "arrowup": 1, "arrowdown": 1, "sticker": 1,
    "fibchannel": 3, "xabcd": 5, "abcd": 4, "headshoulders": 7, "elliott": 6,
    "cyclelines": 2, "daterange": 2, "forecast": 2,
    "circle": 2, "arc": 3, "rotatedrect": 3, "flag": 1,
}
DRAWING_KINDS = tuple(_KIND_POINTS)


def _check_points(points: Any, need: int | None = None, *, min_points: int = 1) -> list[dict]:
    """A non-empty list of {"ts", "price"} with real numbers, or ValueError naming `points`.

    When ``need`` is given, the list must hold exactly that many anchors — the
    arity the drawing's kind requires. Variable-length kinds pass ``need=None``
    and ``min_points=2`` (capped at 500 to bound payload size).
    """
    if not isinstance(points, list) or not points:
        raise ValueError("points must be a non-empty list of {ts, price}")
    if len(points) > 500:
        raise ValueError(f"points cannot exceed 500 anchors, got {len(points)}")
    for p in points:
        if not isinstance(p, dict):
            raise ValueError("points must be a non-empty list of {ts, price}")
        for k in ("ts", "price"):
            v = p.get(k)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                raise ValueError(f"points[].{k} must be a finite number")
    if need is not None and len(points) != need:
        raise ValueError(f"this kind needs exactly {need} point(s), got {len(points)}")
    if need is None and len(points) < min_points:
        raise ValueError(f"this kind needs at least {min_points} point(s), got {len(points)}")
    return points


def _make_drawings_handler(cfg: "Config", db: JournalDB, tools: Tools, respond):
    """POST /api/drawings — add / update / remove / clear chart drawings (token).

    Drawings are page state, not journal records, so this talks to the DB directly
    like the watchlist and alerts handlers (no trade invariants to protect).
    """
    token = cfg.web.write_token

    async def handler(req):
        if _bad_token(req, token):
            return respond({"error": "forbidden — wrong or missing X-Journal-Token"}, status=403)
        try:
            body = json.loads(await req.text() or "{}") or {}
        except json.JSONDecodeError:
            return respond({"error": "body must be JSON"}, status=400)
        if not isinstance(body, dict):
            return respond({"error": "body must be a JSON object"}, status=400)
        action = str(body.get("action", "")).lower()
        extra: dict[str, Any] = {}
        try:
            if action in ("add", "clear"):
                raw_sym, raw_tf = body.get("symbol", ""), body.get("tf", "")
                if not isinstance(raw_sym, str) or not isinstance(raw_tf, str):
                    return respond({"error": "symbol and tf must be strings"}, status=400)
                symbol = tools._sym(raw_sym.strip()) if raw_sym.strip() else ""
                tf = _canon_or_raw(raw_tf)
                if not symbol:
                    return respond({"error": "symbol required"}, status=400)
                if action == "add":
                    if not tf:
                        return respond({"error": "tf required"}, status=400)
                    kind = str(body.get("kind", "")).strip().lower()
                    if kind not in DRAWING_KINDS:
                        return respond({"error": f"kind must be one of {'|'.join(DRAWING_KINDS)}"},
                                       status=400)
                    need = _KIND_POINTS[kind]
                    points = _check_points(body.get("points"), need, min_points=2 if need is None else 1)
                    style = body.get("style")
                    if style is not None and not isinstance(style, dict):
                        return respond({"error": "style must be an object"}, status=400)
                    extra["id"] = db.drawing_add(symbol, tf, kind, points, style)
                    msg = f"drawing #{extra['id']}: {symbol} {tf} {kind}"
                else:
                    clear_tf = None if (not tf or tf.upper() in ("ALL", "*")) else tf
                    n = db.drawings_clear(symbol, clear_tf)
                    tf = clear_tf
                    msg = f"cleared {n} drawings on {symbol} {clear_tf or 'ALL'}"
            elif action in ("update", "remove"):
                did = int(body["id"])
                points, style = body.get("points"), body.get("style")
                if action == "update":
                    if points is None and style is None:
                        return respond({"error": "update needs points and/or style"}, status=400)
                    if points is not None:
                        points = _check_points(points)
                    if style is not None and not isinstance(style, dict):
                        return respond({"error": "style must be an object"}, status=400)
                row = db.conn.execute("SELECT symbol, tf FROM drawings WHERE id=?", (did,)).fetchone()
                if row is None:
                    return respond({"error": f"no drawing #{did}"}, status=404)
                symbol, tf = row[0], row[1]
                if action == "remove":
                    db.drawing_remove(did)
                else:
                    db.drawing_update(did, points, style)
                msg = f"{action} drawing #{did}"
            else:
                return respond({"error": "action must be add|update|remove|clear"}, status=400)
        except (KeyError, TypeError, ValueError) as e:
            return respond({"error": f"bad request: {e}"}, status=400)
        log.info("web: drawings %s", msg)
        return respond({"ok": True, **extra, "drawings": db.drawings_for(symbol, tf)})

    return handler


async def serve(cfg: "Config", db: JournalDB, notifiers: list[Any], tools: Tools | None = None,
                feed: Any | None = None) -> None:
    """Background task: run the HTTP server until cancelled."""
    from aiohttp import web

    if cfg.webhook.enabled and not cfg.webhook.secret:
        log.error("webhook.enabled but webhook.secret is empty — webhook route NOT registered")
    runner = web.AppRunner(build_app(cfg, db, notifiers, tools, feed))
    await runner.setup()
    site = web.TCPSite(runner, cfg.web.host, cfg.web.port)
    await site.start()
    log.info("web: http://%s:%d/  (dashboard %s, webhook %s)", cfg.web.host, cfg.web.port,
             "on" if cfg.web.enabled and cfg.web.dashboard else "off",
             "on" if cfg.webhook.enabled and cfg.webhook.secret else "off")
    try:
        while True:
            await asyncio.sleep(3600)
    finally:
        await runner.cleanup()
