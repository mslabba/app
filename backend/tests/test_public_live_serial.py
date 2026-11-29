"""
Pure unit tests for the stored display-board serial number (issue #91).

The board shows the player's STORED serial_number (assigned at
approval, unique per event) — not the computed Player N of M from
issue #83. No database, no Firebase: imports only ``app.public_live``
(stdlib-only). Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_public_live_serial.py -v
"""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.public_live import public_player_payload


def _payload(*, player=None, auction=None):
    return public_player_payload(
        event={"id": "ev1", "name": "Test Cup"},
        auction=auction or {"status": "in_progress", "current_bid": 5000},
        player=player,
        category=None,
        sold_team=None,
        sponsors=[],
    )


def test_player_on_block_shows_stored_serial():
    out = _payload(
        player={
            "id": "p12",
            "name": "Arjun",
            "status": "current",
            "base_price": 1000,
            "serial_number": 27,
        },
    )
    assert out["player"]["serial_number"] == 27
    assert "player_number" not in out["player"]
    assert "total_players" not in out["player"]


def test_sold_player_shows_stored_serial():
    out = _payload(
        player={
            "id": "p12",
            "name": "Arjun",
            "status": "sold",
            "base_price": 1000,
            "sold_price": 8000,
            "serial_number": 27,
        },
    )
    assert out["player"]["serial_number"] == 27


def test_just_sold_synthetic_player_keeps_last_result_serial():
    out = _payload(
        player=None,
        auction={
            "status": "in_progress",
            "current_bid": None,
            "last_result": {
                "type": "sold",
                "player_id": "p12",
                "player_name": "Arjun",
                "price": 8000,
                "serial_number": 27,
                "at": "2099-01-01T00:00:00Z",
            },
        },
    )
    assert out["player"]["serial_number"] == 27
    assert out["player"]["status"] == "sold"


def test_player_without_serial_has_no_serial():
    out = _payload(
        player={"id": "p12", "name": "Arjun", "status": "current", "base_price": 1000},
    )
    assert out["player"]["serial_number"] is None
    assert "player_number" not in out["player"]
    assert "total_players" not in out["player"]
