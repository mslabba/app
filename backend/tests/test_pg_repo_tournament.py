"""
Postgres integration tests for tournament conduction storage.

Requires a local Postgres (same setup as test_pg_repo_schedule.py):
  cd backend
  export DATABASE_URL=postgresql+psycopg://powerauction:powerauction@localhost:5434/powerauction
  export DATA_BACKEND=postgres
  export PYTHONPATH=.
  pytest tests/test_pg_repo_tournament.py -v

Skips when Postgres is not available. The migration
20261217_0014 must have run (alembic upgrade head).
"""

from __future__ import annotations

import os
import uuid

import pytest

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


pytestmark = pytest.mark.skipif(not _db_available(), reason="Local Postgres not available")


@pytest.fixture()
def tournament_fixture():
    from app.data import pg_repo
    from app.schedule import generate_schedule
    from app.tournament import (
        default_checklist_template,
        generate_matches_from_schedule,
        match_generated_notifications,
    )

    suffix = uuid.uuid4().hex[:8]
    org = f"test-org-{suffix}"
    event_id = f"test-event-{suffix}"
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
            "name": f"Test Tournament {suffix}",
            "date": "2027-01-10",
            "status": "not_started",
            "rules": {},
            "payment_settings": {"collect_payment": False, "registration_fee": None},
            "created_by": org,
        }
    )
    conditions = {
        "groups": [{"name": "Pro", "teams": ["Pro A", "Pro B", "Pro C", "Pro D"]}],
        "finals_per_group": True,
        "matches_per_day": 4,
        "overs": 12,
        "days": 2,
    }
    schedule_doc = {"conditions": conditions, "schedule": generate_schedule(conditions)}
    matches = generate_matches_from_schedule(
        event_id, schedule_doc, [], default_checklist_template(),
        venue="Test Ground", now="2027-01-10T09:00:00+00:00",
    )
    notifications = []
    for match in matches:
        notifications.extend(
            match_generated_notifications(match, "2027-01-10T09:00:00+00:00")
        )

    yield {
        "event_id": event_id,
        "org": org,
        "matches": matches,
        "notifications": notifications,
    }

    try:
        from sqlalchemy import select

        from app.data.pg_repo import _session
        from app.models import (
            Event,
            TournamentChecklistTemplate,
            TournamentMatch,
            TournamentNotification,
            User,
        )

        with _session() as s:
            for model in (
                TournamentNotification,
                TournamentMatch,
                TournamentChecklistTemplate,
            ):
                for row in s.scalars(
                    select(model).where(model.event_id == event_id)
                ).all():
                    s.delete(row)
            event = s.get(Event, event_id)
            if event is not None:
                s.delete(event)
            user = s.get(User, org)
            if user is not None:
                s.delete(user)
            s.commit()
    except Exception:
        pass


def test_matches_template_notifications_round_trip(tournament_fixture):
    from app.data import pg_repo
    from app.tournament import default_checklist_template

    event_id = tournament_fixture["event_id"]
    matches = tournament_fixture["matches"]
    assert len(matches) == 7  # 6 round robin + final

    pg_repo.replace_tournament_matches(event_id, matches)
    listed = pg_repo.list_tournament_matches(event_id)
    assert [m["match_number"] for m in listed] == list(range(1, 8))
    assert listed[0]["checklist"][0]["key"] == "pitch_ready"

    first = dict(listed[0])
    first["status"] = "toss"
    pg_repo.save_tournament_match(first)
    assert pg_repo.get_tournament_match(event_id, first["id"])["status"] == "toss"
    assert pg_repo.get_tournament_match("other-event", first["id"]) is None

    assert pg_repo.get_checklist_template(event_id) is None
    pg_repo.save_checklist_template(event_id, default_checklist_template())
    assert len(pg_repo.get_checklist_template(event_id)) == 13

    pg_repo.save_tournament_notifications(
        event_id, tournament_fixture["notifications"]
    )
    stored = pg_repo.list_tournament_notifications(event_id)
    assert len(stored) == 14
    assert all(n["status"] == "gated" for n in stored)
