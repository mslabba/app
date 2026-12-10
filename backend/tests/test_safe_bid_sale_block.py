"""
Block sales above the team's max safe bid (sell_player_directly).

The max safe bid is the most a team can pay while still covering
base-price obligations for its unfilled squad slots (remaining budget
minus obligations, via utils.base_price_calculator — the same formula
GET /teams/{id}/max-safe-bid/{event} returns). These tests drive
server.py's Firestore sell path against the same in-memory fake
Firestore as test_serial_numbers_firestore.py (no live Firestore,
no credentials). The async endpoint is driven with asyncio.run — the
suite has no pytest-asyncio. Run:

  cd backend
  export PYTHONPATH=.
  .venv/bin/python -m pytest tests/test_safe_bid_sale_block.py -v
"""

from __future__ import annotations

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import HTTPException

import server
from test_serial_numbers_firestore import _FakeFirestore

ADMIN = {"uid": "u1", "role": "super_admin"}

CATEGORIES = [
    {
        "id": "cat1",
        "event_id": "ev1",
        "name": "Platinum",
        "min_players": 2,
        "max_players": 4,
        "color": "#b01020",
        "base_price": 200000,
    },
    {
        "id": "cat2",
        "event_id": "ev1",
        "name": "Gold",
        "min_players": 2,
        "max_players": 4,
        "color": "#d4a017",
        "base_price": 100000,
    },
]

TEAM = {
    "id": "t1",
    "event_id": "ev1",
    "name": "Kochi Strikers",
    "logo_url": "https://example.com/kochi.png",
    "color": "#b01020",
    "budget": 1000000,
    "spent": 0,
    "remaining": 1000000,
    "players_count": 0,
}

PLAYERS = [
    {
        "id": "p1",
        "event_id": "ev1",
        "category_id": "cat1",
        "name": "Shubman Gill",
        "photo_url": "https://example.com/shubman.jpg",
        "status": "available",
        "base_price": 200000,
    },
    {
        "id": "p2",
        "event_id": "ev1",
        "category_id": "cat2",
        "name": "Rashid Khan",
        "photo_url": "https://example.com/rashid.jpg",
        "status": "available",
        "base_price": 100000,
    },
]

STATE = {
    "id": "auction_ev1",
    "event_id": "ev1",
    "status": "in_progress",
    "current_player_id": "p1",
    "current_bid": 260000,
    "current_team_id": "t1",
    "current_team_name": "Kochi Strikers",
    "bid_history": [],
}


def _build_db(*, sold_players=None, categories=None):
    """Fake Firestore. sold_players: {(category_id): count} of players
    the team already owns — they reduce the base-price obligations."""
    players = [dict(p) for p in PLAYERS]
    for category_id, count in (sold_players or {}).items():
        for i in range(count):
            players.append(
                {
                    "id": f"sold-{category_id}-{i}",
                    "event_id": "ev1",
                    "category_id": category_id,
                    "name": f"Owned {category_id} {i}",
                    "status": "sold",
                    "sold_to_team_id": "t1",
                    "sold_price": 100000,
                    "base_price": 100000,
                }
            )
    return _FakeFirestore(
        {
            "events": [
                {"id": "ev1", "name": "Test Cup", "created_by": "u1"},
            ],
            "categories": categories if categories is not None else [dict(c) for c in CATEGORIES],
            "teams": [dict(TEAM)],
            "players": players,
            "auction_state": [dict(STATE)],
        }
    )


def _patch(monkeypatch, db):
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "_USE_POSTGRES", False)
    monkeypatch.setattr(server, "_pg", None)
    return db


@pytest.fixture()
def fake_db(monkeypatch):
    return _patch(monkeypatch, _build_db())


def _team(db):
    return db.collection("teams")._docs["t1"]


def _player(db, player_id):
    return db.collection("players")._docs[player_id]


# With no players owned yet the obligations are 2 x 200,000 (Platinum)
# + 2 x 100,000 (Gold) = 600,000, so max safe bid = 1,000,000 - 600,000
# = 400,000. Note the endpoint's category adjustment does not change
# this: it looks the category up by name in obligations keyed by id,
# so the adjustment never applies — the shared helper keeps the
# endpoint's exact behaviour, on the conservative side.


def test_sell_at_exact_max_safe_bid_succeeds(fake_db):
    result = asyncio.run(server.sell_player_directly("p1", "t1", 400000, "ev1", ADMIN))
    assert result["team_name"] == "Kochi Strikers"
    assert _player(fake_db, "p1")["status"] == "sold"
    assert _player(fake_db, "p1")["sold_price"] == 400000
    assert _team(fake_db)["remaining"] == 600000


def test_sell_above_max_safe_bid_blocked(fake_db):
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(server.sell_player_directly("p1", "t1", 400001, "ev1", ADMIN))
    assert excinfo.value.status_code == 400
    assert "Sale blocked" in excinfo.value.detail
    assert "400,001" in excinfo.value.detail
    assert "400,000" in excinfo.value.detail  # max safe bid
    assert "600,000" in excinfo.value.detail  # obligations to keep
    # Nothing was applied: player still available, purse untouched.
    assert _player(fake_db, "p1")["status"] == "available"
    assert _team(fake_db)["remaining"] == 1000000


def test_sell_with_no_obligations_up_to_remaining(monkeypatch):
    # Team already meets every category minimum: obligations are 0,
    # so the max safe bid is the whole remaining budget.
    db = _patch(monkeypatch, _build_db(sold_players={"cat1": 2, "cat2": 2}))
    result = asyncio.run(server.sell_player_directly("p1", "t1", 900000, "ev1", ADMIN))
    assert result["team_name"] == "Kochi Strikers"
    assert _player(db, "p1")["status"] == "sold"
    assert _team(db)["remaining"] == 100000


def test_sell_when_safe_bid_unavailable_does_not_block(monkeypatch):
    # Categories missing min_players cannot build a Category, so the
    # safe-bid calculation fails — the sale must fail OPEN, not block.
    broken = [dict(c) for c in CATEGORIES]
    for c in broken:
        c.pop("min_players")
    db = _patch(monkeypatch, _build_db(categories=broken))
    result = asyncio.run(server.sell_player_directly("p1", "t1", 900000, "ev1", ADMIN))
    assert result["team_name"] == "Kochi Strikers"
    assert _player(db, "p1")["status"] == "sold"


def test_compute_max_safe_bid_matches_endpoint_figures():
    from models import Category

    categories = [Category(**c) for c in CATEGORIES]
    details = server._compute_max_safe_bid(1000000, categories, [], "Platinum")
    assert details["max_safe_bid"] == 400000
    assert details["base_price_obligations"] == 600000
    assert details["remaining_budget"] == 1000000
    assert details["can_bid_safely"] is True
    # The team already owning the Platinum minimum removes that
    # category's obligation entirely.
    owned = [{"category_id": "cat1"}, {"category_id": "cat1"}]
    details = server._compute_max_safe_bid(1000000, categories, owned, "Platinum")
    assert details["base_price_obligations"] == 200000
    assert details["max_safe_bid"] == 800000
