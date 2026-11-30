"""
Pure unit tests for the display-board mode (player card vs teams board).

The organizer sets the mode with ``POST /events/{event_id}/display-mode``;
``player`` shows the player card, ``teams`` the multi-team scoreboard.
Stored on the auction_state record (Postgres ``raw_firestore`` meta /
Firestore doc) so both boards pick it up on their next poll. No
database, no Firebase: the endpoint is driven with a fake ``_pg`` and a
stubbed ownership check. Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_display_mode.py -v
"""

from __future__ import annotations

import asyncio
import os
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import server
from app.data.serializers import auction_state_to_dict
from app.public_live import public_player_payload, public_teams_payload
from models import AuctionState, DisplayModeUpdate


# --- mode validation / normalization --------------------------------------


def test_mode_ids_are_player_and_teams():
    assert server.DISPLAY_MODE_IDS == ("player", "teams")


def test_normalize_known_mode_passes_through():
    assert server.normalize_display_mode("player") == "player"
    assert server.normalize_display_mode("  Teams ") == "teams"
    assert server.normalize_display_mode("PLAYER") == "player"


def test_normalize_unknown_or_missing_returns_none():
    assert server.normalize_display_mode("banana") is None
    assert server.normalize_display_mode(None) is None
    assert server.normalize_display_mode("") is None
    assert server.normalize_display_mode(42) is None


def test_display_mode_update_payload():
    assert DisplayModeUpdate(mode="teams").mode == "teams"


# --- Pydantic AuctionState --------------------------------------------------


def test_auction_state_defaults_to_player_mode():
    state = AuctionState(id="auction_ev1", event_id="ev1")
    assert state.display_mode == "player"


def test_auction_state_accepts_teams_mode():
    state = AuctionState(id="auction_ev1", event_id="ev1", display_mode="teams")
    assert state.display_mode == "teams"


# --- serializer: meta-dict read ----------------------------------------------


def _state_row(**overrides):
    kwargs = {
        "event_id": "ev1",
        "current_player_id": None,
        "current_bid": None,
        "current_team_id": None,
        "current_team_name": None,
        "timer_started_at": None,
        "timer_duration": 60,
        "status": "in_progress",
        "raw_firestore": {},
    }
    kwargs.update(overrides)
    return SimpleNamespace(**kwargs)


def test_serializer_reads_display_mode_from_meta():
    assert auction_state_to_dict(_state_row(raw_firestore={"display_mode": "teams"}))[
        "display_mode"
    ] == "teams"


def test_serializer_defaults_display_mode_for_old_rows():
    assert auction_state_to_dict(_state_row())["display_mode"] == "player"
    assert auction_state_to_dict(_state_row(raw_firestore=None))["display_mode"] == "player"
    assert auction_state_to_dict(_state_row(raw_firestore={"spin": {}}))["display_mode"] == "player"


# --- public player payload ----------------------------------------------------


def _player_payload(*, auction=None, current_team=None):
    return public_player_payload(
        event={"id": "ev1", "name": "Test Cup"},
        auction=auction or {"status": "in_progress", "current_bid": 5000},
        player=None,
        category=None,
        sold_team=None,
        sponsors=[],
        current_team=current_team,
    )


def test_player_payload_carries_display_mode():
    out = _player_payload(auction={"status": "in_progress", "display_mode": "teams"})
    assert out["auction"]["display_mode"] == "teams"


def test_player_payload_defaults_display_mode_to_player():
    out = _player_payload()
    assert out["auction"]["display_mode"] == "player"


def test_player_payload_carries_current_team_logo():
    out = _player_payload(
        auction={
            "status": "in_progress",
            "current_bid": 7000,
            "current_team_id": "t1",
            "current_team_name": "Falcons",
        },
        current_team={"id": "t1", "name": "Falcons", "logo_url": "https://x/logo.png"},
    )
    assert out["auction"]["current_team_logo_url"] == "https://x/logo.png"


def test_player_payload_current_team_logo_null_without_leader():
    out = _player_payload()
    assert out["auction"]["current_team_logo_url"] is None


# --- public teams payload: latest_sale ----------------------------------------


def _teams_payload(*, auction=None):
    return public_teams_payload(
        event={"id": "ev1", "name": "Test Cup"},
        auction=auction,
        teams=[],
        categories=[],
        sold_players=[],
        sponsors=[],
    )


def test_teams_payload_latest_sale_from_raw_last_result():
    # Stale `at` on purpose: latest_sale uses the RAW last_result, not
    # the 12s-fresh-gated one — a sale stays the latest sale.
    out = _teams_payload(
        auction={
            "status": "in_progress",
            "last_result": {
                "type": "sold",
                "player_id": "p12",
                "player_name": "Arjun",
                "price": 8000,
                "team_id": "t1",
                "team_name": "Falcons",
                "at": "2020-01-01T00:00:00Z",
            },
        }
    )
    assert out["latest_sale"] == {
        "player_name": "Arjun",
        "team_name": "Falcons",
        "price": 8000,
    }


def test_teams_payload_latest_sale_null_without_any_sale():
    assert _teams_payload()["latest_sale"] is None
    assert _teams_payload(auction={"status": "in_progress"})["latest_sale"] is None


def test_teams_payload_latest_sale_null_for_unsold_result():
    out = _teams_payload(
        auction={
            "status": "in_progress",
            "last_result": {
                "type": "unsold",
                "player_id": "p12",
                "player_name": "Arjun",
                "price": None,
                "team_id": None,
                "team_name": None,
                "at": "2099-01-01T00:00:00Z",
            },
        }
    )
    assert out["latest_sale"] is None


# --- endpoint: POST /events/{event_id}/display-mode ---------------------------
#
# Driven directly (FastAPI Depends defaults do not apply on a direct call)
# with the ownership check stubbed and a fake Postgres repo — no DB, no
# Firebase.


class _FakePg:
    def __init__(self):
        self.calls = []

    def set_display_mode(self, event_id, mode):
        self.calls.append((event_id, mode))
        return {"display_mode": mode}


@pytest.fixture
def _stubbed_server(monkeypatch):
    async def _owner_ok(event_id, user):
        return True

    monkeypatch.setattr(server, "check_event_ownership", _owner_ok)
    fake_pg = _FakePg()
    monkeypatch.setattr(server, "_USE_POSTGRES", True)
    monkeypatch.setattr(server, "_pg", fake_pg)
    return fake_pg


def test_endpoint_sets_teams_mode_via_postgres(_stubbed_server):
    out = asyncio.run(
        server.update_display_mode(
            "ev1", DisplayModeUpdate(mode="  TEAMS "), current_user={"id": "u1"}
        )
    )
    assert out == {
        "message": "Display mode updated successfully",
        "display_mode": "teams",
    }
    assert _stubbed_server.calls == [("ev1", "teams")]


def test_endpoint_rejects_unknown_mode(_stubbed_server):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(
            server.update_display_mode(
                "ev1", DisplayModeUpdate(mode="banana"), current_user={"id": "u1"}
            )
        )
    assert excinfo.value.status_code == 400
    assert _stubbed_server.calls == []


def test_endpoint_forbids_non_owner(monkeypatch):
    from fastapi import HTTPException

    async def _owner_no(event_id, user):
        return False

    monkeypatch.setattr(server, "check_event_ownership", _owner_no)
    fake_pg = _FakePg()
    monkeypatch.setattr(server, "_USE_POSTGRES", True)
    monkeypatch.setattr(server, "_pg", fake_pg)

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(
            server.update_display_mode(
                "ev1", DisplayModeUpdate(mode="teams"), current_user={"id": "u2"}
            )
        )
    assert excinfo.value.status_code == 403
    assert fake_pg.calls == []
