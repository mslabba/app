"""
Player-card template config (issue #92).

Model + public-payload tests. No database, no Firebase: the config
lives on the Event record (JSONB on Postgres, plain field on
Firestore) and is read back through the public board payload. Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_player_card_config.py -v
"""

from __future__ import annotations

import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.public_live import public_player_payload


def _payload(*, event=None, player=None):
    return public_player_payload(
        event=event or {"id": "ev1", "name": "Test Cup"},
        auction={"status": "in_progress", "current_bid": 24000},
        player=player,
        category={"name": "Platinum", "color": "#38bdf8"},
        sold_team=None,
        sponsors=[],
    )


def test_event_config_defaults_to_none():
    from models import Event, EventCreate

    assert EventCreate(
        name="Cup",
        date="2026-12-01",
        rules={"min_squad_size": 11, "max_squad_size": 18, "min_bid_increment": 500, "timer_duration": 60, "rtm_cards_per_team": 2},
    ).player_card_config is None
    ev = Event(
        id="ev1",
        name="Cup",
        date="2026-12-01",
        rules={"min_squad_size": 11, "max_squad_size": 18, "min_bid_increment": 500, "timer_duration": 60, "rtm_cards_per_team": 2},
        created_at="2026-11-29T00:00:00+00:00",
        created_by="u1",
    )
    assert ev.player_card_config is None


def test_event_accepts_card_config_dict():
    from models import EventCreate

    cfg = {"showSerial": True, "showRuns": False, "showCurrentBid": True}
    created = EventCreate(
        name="Cup",
        date="2026-12-01",
        rules={"min_squad_size": 11, "max_squad_size": 18, "min_bid_increment": 500, "timer_duration": 60, "rtm_cards_per_team": 2},
        player_card_config=cfg,
    )
    assert created.player_card_config == cfg


def test_player_stats_accepts_strike_rate():
    from models import PlayerCreate, PlayerStats

    stats = PlayerStats(matches=42, runs=1186, wickets=38, strike_rate=142.6)
    assert stats.strike_rate == 142.6
    assert PlayerStats().strike_rate is None
    p = PlayerCreate(
        name="Arjun Nair",
        category_id="c1",
        base_price=10000,
        stats={"matches": 42, "runs": 1186, "wickets": 38, "strike_rate": 142.6},
    )
    assert p.stats.strike_rate == 142.6


def test_public_payload_passes_strike_rate_through():
    out = _payload(
        player={
            "id": "p1",
            "name": "Arjun Nair",
            "status": "current",
            "base_price": 10000,
            "serial_number": 27,
            "stats": {"matches": 42, "runs": 1186, "wickets": 38, "strike_rate": 142.6},
        },
    )
    assert out["player"]["stats"] == {
        "matches": 42,
        "runs": 1186,
        "wickets": 38,
        "strike_rate": 142.6,
    }


def test_public_event_carries_card_config():
    cfg = {"showSerial": True, "showCategory": False}
    out = _payload(event={"id": "ev1", "name": "Test Cup", "player_card_config": cfg})
    assert out["event"]["player_card_config"] == cfg


def test_public_event_without_config_reads_none():
    out = _payload()
    assert out["event"]["player_card_config"] is None


def test_pg_event_serializer_carries_card_config():
    from app.data.serializers import event_to_dict

    row = SimpleNamespace(
        id="ev1",
        name="Test Cup",
        date="2026-12-01",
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
        serial_starting_number=1,
        player_card_config={"showSerial": False},
    )
    assert event_to_dict(row)["player_card_config"] == {"showSerial": False}


def test_pg_event_serializer_without_config_reads_none():
    from app.data.serializers import event_to_dict

    row = SimpleNamespace(
        id="ev1",
        name="Test Cup",
        date="2026-12-01",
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
        serial_starting_number=1,
    )
    # Old rows / objects without the attribute read as None, not a crash.
    assert event_to_dict(row)["player_card_config"] is None
