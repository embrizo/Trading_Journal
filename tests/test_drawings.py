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
