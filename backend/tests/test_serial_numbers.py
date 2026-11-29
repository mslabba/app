"""
Stored player serial numbers (issue #91).

Model-level tests run everywhere. The pg_repo tests need a local
Postgres (same gate as test_pg_repo_auction.py — Docker Postgres with
migrations applied, ./scripts/local_db_up.sh); they skip otherwise.

Run:
  cd backend
  export PYTHONPATH=.
  pytest tests/test_serial_numbers.py -v
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timezone

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://powerauction:powerauction@localhost:5434/powerauction",
)
os.environ.setdefault("DATA_BACKEND", "postgres")

try:
    from app.core.config import get_settings

    get_settings.cache_clear()
except Exception:
    pass


def _db_available() -> bool:
    try:
        from app.data import pg_repo

        return pg_repo.health_check()
    except Exception:
        return False


pytestmark_pg = pytest.mark.skipif(
    not _db_available(), reason="Local Postgres not available"
)


# ---- Model defaults / validation (no database) -------------------------


def test_player_serial_number_defaults_to_none():
    from models import Player

    p = Player(id="p1", name="Arjun", category_id="c1", base_price=1000)
    assert p.serial_number is None


def test_player_carries_stored_serial():
    from models import Player

    p = Player(
        id="p1", name="Arjun", category_id="c1", base_price=1000, serial_number=27
    )
    assert p.serial_number == 27


def test_event_serial_start_defaults_to_one():
    from models import Event, EventRules

    e = Event(
        id="ev1",
        name="Test Cup",
        date="2026-12-01",
        rules=EventRules(),
        created_at="2026-11-29T00:00:00Z",
        created_by="org1",
    )
    assert e.serial_starting_number == 1


def test_event_create_rejects_serial_start_below_one():
    from models import EventCreate, EventRules
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        EventCreate(
            name="Test Cup",
            date="2026-12-01",
            rules=EventRules(),
            serial_starting_number=0,
        )


def test_event_create_serial_start_defaults_to_none():
    # None = "leave unchanged" on update; create treats it as 1.
    from models import EventCreate, EventRules

    e = EventCreate(name="Test Cup", date="2026-12-01", rules=EventRules())
    assert e.serial_starting_number is None


# ---- pg_repo: approval + backfill (needs Postgres) ----------------------


def _make_event(pg_repo, suffix: str, *, serial_start: int = 1):
    event_id = f"test-serial-ev-{suffix}"
    cat_id = f"test-serial-cat-{suffix}"
    org = f"test-serial-org-{suffix}"
    pg_repo.upsert_user(
        {
            "uid": org,
            "email": f"org-{suffix}@test.local",
            "role": "event_organizer",
            "display_name": "Test Org",
        }
    )
    pg_repo.create_event(
        {
            "id": event_id,
            "name": f"Serial Cup {suffix}",
            "date": "2026-12-01",
            "status": "not_started",
            "rules": {},
            "payment_settings": {"collect_payment": False, "registration_fee": None},
            "created_by": org,
            "serial_starting_number": serial_start,
        }
    )
    pg_repo.create_category(
        {
            "id": cat_id,
            "event_id": event_id,
            "name": "A",
            "min_players": 1,
            "max_players": 50,
            "base_price": 10000,
        }
    )
    return event_id, cat_id


def _make_registration(pg_repo, suffix: str, event_id: str, name: str) -> str:
    reg_id = f"test-serial-reg-{suffix}-{name}"
    pg_repo.create_registration(
        {
            "id": reg_id,
            "event_id": event_id,
            "name": name,
            "status": "pending_approval",
            "registered_at": datetime.now(timezone.utc).isoformat(),
        }
    )
    return reg_id


@pytestmark_pg
def test_approve_assigns_serials_from_event_start():
    from app.data import pg_repo

    suffix = uuid.uuid4().hex[:8]
    event_id, cat_id = _make_event(pg_repo, suffix, serial_start=101)
    r1 = _make_registration(pg_repo, suffix, event_id, "one")
    r2 = _make_registration(pg_repo, suffix, event_id, "two")

    res1 = pg_repo.approve_registration_atomic(r1, category_id=cat_id, base_price=10000)
    res2 = pg_repo.approve_registration_atomic(r2, category_id=cat_id, base_price=10000)
    assert res1["serial_number"] == 101
    assert res2["serial_number"] == 102
    assert pg_repo.get_player(res1["player_id"])["serial_number"] == 101
    assert pg_repo.get_player(res2["player_id"])["serial_number"] == 102


@pytestmark_pg
def test_create_player_assigns_next_serial():
    from app.data import pg_repo

    suffix = uuid.uuid4().hex[:8]
    event_id, cat_id = _make_event(pg_repo, suffix, serial_start=1)
    p1 = pg_repo.create_player(
        {
            "id": f"test-serial-p1-{suffix}",
            "event_id": event_id,
            "category_id": cat_id,
            "name": "Direct One",
            "base_price": 10000,
            "status": "available",
        }
    )
    p2 = pg_repo.create_player(
        {
            "id": f"test-serial-p2-{suffix}",
            "event_id": event_id,
            "category_id": cat_id,
            "name": "Direct Two",
            "base_price": 10000,
            "status": "available",
        }
    )
    assert p1["serial_number"] == 1
    assert p2["serial_number"] == 2


@pytestmark_pg
def test_backfill_assigns_in_approval_order_and_is_idempotent():
    from app.data import pg_repo
    from app.data.pg_repo import _session
    from app.models import Player

    suffix = uuid.uuid4().hex[:8]
    event_id, cat_id = _make_event(pg_repo, suffix, serial_start=1)

    # Three players with no serial yet (as approved before issue #91).
    pids = {
        "alpha": f"test-serial-bf-a-{suffix}",
        "bravo": f"test-serial-bf-b-{suffix}",
        "charlie": f"test-serial-bf-c-{suffix}",
    }
    with _session() as s:
        for name, pid in pids.items():
            s.add(
                Player(
                    id=pid,
                    event_id=event_id,
                    category_id=cat_id,
                    name=name,
                    base_price=10000,
                    status="available",
                    serial_number=None,
                )
            )
        s.commit()

    # Approval order: bravo first, then alpha, then charlie.
    approved_order = [
        ("bravo", datetime(2026, 11, 20, 10, 0, tzinfo=timezone.utc)),
        ("alpha", datetime(2026, 11, 21, 10, 0, tzinfo=timezone.utc)),
        ("charlie", datetime(2026, 11, 22, 10, 0, tzinfo=timezone.utc)),
    ]
    for name, at in approved_order:
        reg_id = _make_registration(pg_repo, suffix, event_id, f"reg-{name}")
        pg_repo.update_registration(
            reg_id,
            {
                "status": "approved",
                "approved_at": at,
                "player_id": pids[name],
            },
        )

    result = pg_repo.backfill_serial_numbers(event_id)
    assert result == {"assigned": 3, "already_numbered": 0, "total_players": 3}
    assert pg_repo.get_player(pids["bravo"])["serial_number"] == 1
    assert pg_repo.get_player(pids["alpha"])["serial_number"] == 2
    assert pg_repo.get_player(pids["charlie"])["serial_number"] == 3

    # Re-running assigns nothing.
    again = pg_repo.backfill_serial_numbers(event_id)
    assert again == {"assigned": 0, "already_numbered": 3, "total_players": 3}

    # A new approval continues after the highest serial.
    reg_id = _make_registration(pg_repo, suffix, event_id, "reg-new")
    res = pg_repo.approve_registration_atomic(
        reg_id, category_id=cat_id, base_price=10000
    )
    assert res["serial_number"] == 4
