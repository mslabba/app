"""
last_result on the Firestore sale paths.

The LED board and the stream overlay drive their 12-second
SOLD/UNSOLD flash from ``state.last_result``, but only the Postgres
code ever wrote it (pg_repo._set_last_result) — none of the Firestore
sale paths did, so the flash never fired on the live backend. These
tests drive server.py's Firestore endpoints against the same in-memory
fake Firestore as test_serial_numbers_firestore.py (no live Firestore,
no credentials). The async endpoints are driven with asyncio.run —
the suite has no pytest-asyncio. Run:

  cd backend
  export PYTHONPATH=.
  .venv/bin/python -m pytest tests/test_last_result_firestore.py -v
"""

from __future__ import annotations

import asyncio
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

import server
from test_serial_numbers_firestore import _FakeFirestore

ADMIN = {"uid": "u1", "role": "super_admin"}


def _fresh_state(*, current_team_id="t1", current_bid=260000):
    return {
        "id": "auction_ev1",
        "event_id": "ev1",
        "status": "in_progress",
        "current_player_id": "p1",
        "current_bid": current_bid,
        "current_team_id": current_team_id,
        "current_team_name": "Kochi Strikers" if current_team_id else None,
        "bid_history": [],
    }


@pytest.fixture()
def fake_db(monkeypatch):
    db = _FakeFirestore(
        {
            "events": [
                {"id": "ev1", "name": "Test Cup", "created_by": "u1"},
            ],
            "teams": [
                {
                    "id": "t1",
                    "event_id": "ev1",
                    "name": "Kochi Strikers",
                    "logo_url": "https://example.com/kochi.png",
                    "color": "#b01020",
                    "budget": 1000000,
                    "spent": 0,
                    "remaining": 1000000,
                    "players_count": 0,
                },
            ],
            "players": [
                {
                    "id": "p1",
                    "event_id": "ev1",
                    "category_id": "cat1",
                    "name": "Shubman Gill",
                    "photo_url": "https://example.com/shubman.jpg",
                    "status": "current",
                    "base_price": 200000,
                },
                {
                    "id": "p2",
                    "event_id": "ev1",
                    "category_id": "cat1",
                    "name": "Rashid Khan",
                    "photo_url": "https://example.com/rashid.jpg",
                    "status": "available",
                    "base_price": 150000,
                },
            ],
            "auction_state": [_fresh_state()],
        }
    )
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "_USE_POSTGRES", False)
    monkeypatch.setattr(server, "_pg", None)
    return db


def _state(fake_db):
    return fake_db.collection("auction_state")._docs["auction_ev1"]


def _assert_fresh_at(last_result):
    at = datetime.fromisoformat(last_result["at"])
    age = (datetime.now(timezone.utc) - at).total_seconds()
    assert 0 <= age < 60


def test_sell_player_directly_writes_sold_last_result(fake_db):
    asyncio.run(server.sell_player_directly("p1", "t1", 260000, "ev1", ADMIN))

    state = _state(fake_db)
    assert state["current_player_id"] is None
    lr = state["last_result"]
    assert lr == {
        "type": "sold",
        "player_id": "p1",
        "player_name": "Shubman Gill",
        "photo_url": "https://example.com/shubman.jpg",
        "team_id": "t1",
        "team_name": "Kochi Strikers",
        "team_logo_url": "https://example.com/kochi.png",
        "team_color": "#b01020",
        "price": 260000,
        "at": lr["at"],
    }
    _assert_fresh_at(lr)

    player = fake_db.collection("players")._docs["p1"]
    assert player["status"] == "sold"
    assert player["sold_price"] == 260000
    assert fake_db.collection("teams")._docs["t1"]["remaining"] == 740000


def test_sell_player_not_on_block_writes_no_last_result(fake_db):
    # p2 is on the block; selling p1 directly must not touch the state
    # (mirrors sell_player_atomic, which only writes when current).
    state = _state(fake_db)
    state["current_player_id"] = "p2"
    state["current_bid"] = None
    state["current_team_id"] = None
    state["current_team_name"] = None

    asyncio.run(server.sell_player_directly("p1", "t1", 260000, "ev1", ADMIN))

    state = _state(fake_db)
    assert state["current_player_id"] == "p2"
    assert "last_result" not in state


def test_mark_player_unsold_writes_unsold_last_result(fake_db):
    asyncio.run(server.mark_player_unsold("p1", "ev1", ADMIN))

    state = _state(fake_db)
    assert state["current_player_id"] is None
    lr = state["last_result"]
    assert lr == {
        "type": "unsold",
        "player_id": "p1",
        "player_name": "Shubman Gill",
        "photo_url": "https://example.com/shubman.jpg",
        "team_id": None,
        "team_name": None,
        "price": None,
        "at": lr["at"],
    }
    _assert_fresh_at(lr)
    assert fake_db.collection("players")._docs["p1"]["status"] == "unsold"


def test_finalize_bid_sold_writes_last_result(fake_db):
    result = asyncio.run(server.finalize_bid("p1", "ev1", ADMIN))
    assert result["message"] == "Bid finalized successfully"

    state = _state(fake_db)
    assert state["current_player_id"] is None
    lr = state["last_result"]
    assert lr["type"] == "sold"
    assert lr["player_id"] == "p1"
    assert lr["player_name"] == "Shubman Gill"
    assert lr["team_id"] == "t1"
    assert lr["team_name"] == "Kochi Strikers"
    assert lr["price"] == 260000
    _assert_fresh_at(lr)

    team = fake_db.collection("teams")._docs["t1"]
    assert team["spent"] == 260000
    assert team["remaining"] == 740000
    assert team["players_count"] == 1


def test_finalize_bid_no_bid_writes_unsold_last_result_and_clears_block(fake_db):
    state = _state(fake_db)
    state.update(
        {
            "current_team_id": None,
            "current_team_name": None,
            "current_bid": None,
        }
    )

    result = asyncio.run(server.finalize_bid("p1", "ev1", ADMIN))
    assert result["message"] == "Player marked as unsold"

    state = _state(fake_db)
    assert state["current_player_id"] is None
    lr = state["last_result"]
    assert lr["type"] == "unsold"
    assert lr["player_id"] == "p1"
    assert lr["price"] is None
    _assert_fresh_at(lr)
    assert fake_db.collection("players")._docs["p1"]["status"] == "unsold"


def test_complete_bid_transaction_writes_sold_last_result(fake_db):
    result = asyncio.run(
        server.complete_bid_transaction(
            {
                "player_id": "p1",
                "team_id": "t1",
                "amount": 260000,
                "event_id": "ev1",
            },
            ADMIN,
        )
    )
    assert result["success"] is True

    state = _state(fake_db)
    assert state["current_player_id"] is None
    lr = state["last_result"]
    assert lr["type"] == "sold"
    assert lr["player_id"] == "p1"
    assert lr["team_id"] == "t1"
    assert lr["team_name"] == "Kochi Strikers"
    assert lr["price"] == 260000
    _assert_fresh_at(lr)


def test_last_result_shape_matches_postgres_helpers(fake_db):
    sold = server._firestore_last_result_sold(
        "p1",
        {"name": "Shubman Gill", "photo_url": "https://example.com/s.jpg"},
        "t1",
        {"name": "Kochi Strikers", "logo_url": "https://example.com/k.png", "color": "#b01020"},
        260000,
    )
    assert set(sold) == {
        "type",
        "player_id",
        "player_name",
        "photo_url",
        "team_id",
        "team_name",
        "team_logo_url",
        "team_color",
        "price",
        "at",
    }

    unsold = server._firestore_last_result_unsold(
        "p1", {"name": "Shubman Gill", "photo_url": "https://example.com/s.jpg"}
    )
    assert set(unsold) == {
        "type",
        "player_id",
        "player_name",
        "photo_url",
        "team_id",
        "team_name",
        "price",
        "at",
    }
