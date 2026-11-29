"""
Pure unit tests for the display-board template (issue #95).

Board theme is stored on the Event record: ``midnight`` (the look the
boards shipped with), ``emerald`` or ``royal``. No database, no Firebase.
Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_board_theme.py -v
"""

from __future__ import annotations

import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.board_themes import BOARD_THEME_IDS, DEFAULT_BOARD_THEME, normalize_board_theme
from app.data.serializers import event_to_dict
from app.public_live import _public_event, public_player_payload
from models import BoardThemeUpdate, Event


def _event_kwargs(**overrides):
    kwargs = {
        "id": "ev1",
        "name": "Test Cup",
        "date": "2027-01-10",
        "rules": {},
        "created_at": "2026-11-29T00:00:00Z",
        "created_by": "u1",
    }
    kwargs.update(overrides)
    return kwargs


def test_theme_ids_are_the_shipped_three():
    assert BOARD_THEME_IDS == ("midnight", "emerald", "royal")
    assert DEFAULT_BOARD_THEME == "midnight"


def test_normalize_known_theme_passes_through():
    assert normalize_board_theme("emerald") == "emerald"
    assert normalize_board_theme("  Royal ") == "royal"
    assert normalize_board_theme("MIDNIGHT") == "midnight"


def test_normalize_unknown_or_missing_falls_back_to_midnight():
    assert normalize_board_theme("banana") == "midnight"
    assert normalize_board_theme(None) == "midnight"
    assert normalize_board_theme("") == "midnight"
    assert normalize_board_theme(42) == "midnight"


def test_event_defaults_to_midnight_for_old_records():
    assert Event(**_event_kwargs()).board_theme == "midnight"


def test_event_accepts_each_theme():
    for theme in BOARD_THEME_IDS:
        assert Event(**_event_kwargs(board_theme=theme)).board_theme == theme


def test_board_theme_update_payload():
    assert BoardThemeUpdate(board_theme="emerald").board_theme == "emerald"


def test_public_event_carries_theme_to_the_public_board():
    event = {"id": "ev1", "name": "Test Cup", "board_theme": "royal"}
    assert _public_event(event)["board_theme"] == "royal"


def test_public_event_defaults_theme_when_missing():
    assert _public_event({"id": "ev1", "name": "Test Cup"})["board_theme"] == "midnight"
    assert (
        _public_event({"id": "ev1", "name": "Test Cup", "board_theme": "nope"})["board_theme"]
        == "midnight"
    )


def test_public_player_payload_includes_theme():
    out = public_player_payload(
        event={"id": "ev1", "name": "Test Cup", "board_theme": "emerald"},
        auction={"status": "in_progress", "current_bid": 5000},
        player=None,
        category=None,
        sold_team=None,
        sponsors=[],
        completed_players=None,
        total_players=None,
    )
    assert out["event"]["board_theme"] == "emerald"


def test_event_to_dict_includes_theme():
    row = SimpleNamespace(
        id="ev1",
        name="Test Cup",
        date="2027-01-10",
        status="not_started",
        rules={},
        payment_settings={},
        description=None,
        logo_url=None,
        organizer_logo_url=None,
        banner_url=None,
        created_at=None,
        created_by="u1",
        organizer_name=None,
        organizer_mobile=None,
        has_registration_limit=False,
        registration_limit=None,
        registration_form_config=None,
        board_theme="emerald",
    )
    assert event_to_dict(row)["board_theme"] == "emerald"


def test_event_to_dict_defaults_theme_when_blank():
    row = SimpleNamespace(
        id="ev1",
        name="Test Cup",
        date="2027-01-10",
        status="not_started",
        rules={},
        payment_settings={},
        description=None,
        logo_url=None,
        organizer_logo_url=None,
        banner_url=None,
        created_at=None,
        created_by="u1",
        organizer_name=None,
        organizer_mobile=None,
        has_registration_limit=False,
        registration_limit=None,
        registration_form_config=None,
        board_theme=None,
    )
    assert event_to_dict(row)["board_theme"] == "midnight"
