"""
Local Postgres integration tests for transactional auction paths.

Requires:
  - Docker Postgres running (./scripts/local_db_up.sh)
  - DATABASE_URL set (default local Docker URL)

Run:
  cd backend
  export DATABASE_URL=postgresql+psycopg://powerauction:powerauction@localhost:5434/powerauction
  export DATA_BACKEND=postgres
  export PYTHONPATH=.
  pytest tests/test_pg_repo_auction.py -v
"""

from __future__ import annotations

import os
import uuid

import pytest

# Defaults for local Docker
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://powerauction:powerauction@localhost:5434/powerauction",
)
os.environ.setdefault("DATA_BACKEND", "postgres")

# Clear settings cache after env set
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
def auction_fixture():
    from app.data import pg_repo

    suffix = uuid.uuid4().hex[:8]
    org = f"test-org-{suffix}"
    admin = f"test-admin-{suffix}"
    event_id = f"test-event-{suffix}"
    cat_id = f"test-cat-{suffix}"
    team_id = f"test-team-{suffix}"
    p1 = f"test-p1-{suffix}"
    p2 = f"test-p2-{suffix}"

    pg_repo.upsert_user(
        {
            "uid": org,
            "email": f"org-{suffix}@test.local",
            "role": "event_organizer",
            "display_name": "Test Org",
        }
    )
    pg_repo.upsert_user(
        {
            "uid": admin,
            "email": f"admin-{suffix}@test.local",
            "role": "team_admin",
            "display_name": "Test Admin",
        }
    )
    pg_repo.create_event(
        {
            "id": event_id,
            "name": f"Test Auction {suffix}",
            "date": "2026-12-01",
            "status": "not_started",
            "rules": {},
            "payment_settings": {"collect_payment": False, "registration_fee": None},
            "created_by": org,
        }
    )
    pg_repo.create_category(
        {
            "id": cat_id,
            "event_id": event_id,
            "name": "A",
            "min_players": 1,
            "max_players": 5,
            "base_price": 10000,
        }
    )
    pg_repo.create_team(
        {
            "id": team_id,
            "event_id": event_id,
            "name": "Tigers",
            "budget": 500_000,
            "max_squad_size": 11,
            "admin_uid": admin,
            "admin_email": f"admin-{suffix}@test.local",
        }
    )
    for pid, name in ((p1, "Player One"), (p2, "Player Two")):
        pg_repo.create_player(
            {
                "id": pid,
                "event_id": event_id,
                "category_id": cat_id,
                "name": name,
                "base_price": 10000,
                "status": "available",
            }
        )

    yield {
        "event_id": event_id,
        "team_id": team_id,
        "p1": p1,
        "p2": p2,
        "admin": admin,
        "org": org,
    }

    # Best-effort cleanup (order matters for FKs)
    try:
        from sqlalchemy import select

        from app.data.pg_repo import _session
        from app.models import (
            AuctionState,
            Bid,
            Category,
            Event,
            Player,
            PlayerRegistration,
            Team,
            User,
        )

        with _session() as s:
            for bid in s.scalars(select(Bid).where(Bid.event_id == event_id)).all():
                s.delete(bid)
            st = s.get(AuctionState, event_id)
            if st:
                s.delete(st)
            for reg in s.scalars(
                select(PlayerRegistration).where(PlayerRegistration.event_id == event_id)
            ).all():
                s.delete(reg)
            for pid in (p1, p2):
                pl = s.get(Player, pid)
                if pl:
                    s.delete(pl)
            # also clean approved registration players if any
            for pl in s.scalars(select(Player).where(Player.event_id == event_id)).all():
                s.delete(pl)
            t = s.get(Team, team_id)
            if t:
                s.delete(t)
            c = s.get(Category, cat_id)
            if c:
                s.delete(c)
            e = s.get(Event, event_id)
            if e:
                s.delete(e)
            for uid in (org, admin):
                u = s.get(User, uid)
                if u:
                    s.delete(u)
            s.commit()
    except Exception:
        pass


def test_bid_finalize_and_purse(auction_fixture):
    from app.data import pg_repo

    eid = auction_fixture["event_id"]
    tid = auction_fixture["team_id"]
    p1 = auction_fixture["p1"]

    pg_repo.update_event(eid, {"status": "in_progress"})
    pg_repo.upsert_auction_state(eid, {"status": "in_progress", "timer_duration": 60})
    nxt = pg_repo.set_next_player(eid, p1)
    assert nxt["player_id"] == p1
    assert nxt["base_price"] == 10000

    bid = pg_repo.place_bid_atomic(
        player_id=p1,
        event_id=eid,
        team_id=tid,
        team_name="Tigers",
        amount=15000,
    )
    assert bid["amount"] == 15000

    # Lower/equal bid rejected
    with pytest.raises(ValueError):
        pg_repo.place_bid_atomic(
            player_id=p1,
            event_id=eid,
            team_id=tid,
            team_name="Tigers",
            amount=15000,
        )

    fin = pg_repo.finalize_bid_atomic(p1, eid)
    assert fin["sold"] is True
    assert fin["price"] == 15000

    team = pg_repo.get_team(tid)
    assert team["spent"] == 15000
    assert team["remaining"] == 485_000
    assert team["players_count"] == 1

    player = pg_repo.get_player(p1)
    assert player["status"] == "sold"
    assert player["sold_price"] == 15000
    assert player["sold_to_team_id"] == tid


def test_sell_and_release(auction_fixture):
    from app.data import pg_repo

    eid = auction_fixture["event_id"]
    tid = auction_fixture["team_id"]
    p2 = auction_fixture["p2"]

    sold = pg_repo.sell_player_atomic(
        player_id=p2, team_id=tid, price=20000, event_id=eid
    )
    assert sold["player"]["status"] == "sold"
    assert sold["team"]["spent"] >= 20000

    rel = pg_repo.release_player_atomic(p2)
    assert rel["refunded_amount"] == 20000
    player = pg_repo.get_player(p2)
    assert player["status"] == "available"
    assert player["sold_to_team_id"] is None


def test_registration_flow(auction_fixture):
    from app.data import pg_repo

    eid = auction_fixture["event_id"]
    cat = pg_repo.list_categories(eid)[0]["id"]
    reg_id = f"reg-{uuid.uuid4().hex[:8]}"
    pg_repo.create_registration(
        {
            "id": reg_id,
            "event_id": eid,
            "name": "Applicant",
            "status": "pending_approval",
            "email": "app@test.local",
        }
    )
    assert pg_repo.count_pending_registrations(eid) >= 1
    result = pg_repo.approve_registration_atomic(
        reg_id, category_id=cat, base_price=12000
    )
    assert result["player_id"]
    player = pg_repo.get_player(result["player_id"])
    assert player["name"] == "Applicant"
    assert player["base_price"] == 12000


def test_add_organizer_member_appends_and_dedupes_by_phone():
    """Add-one-member appends without touching the rest of the list, and
    a phone already on the list only gets its name updated (count
    unchanged)."""
    from app.data import pg_repo

    org = f"test-org-{uuid.uuid4().hex[:8]}"
    try:
        first = pg_repo.add_organizer_member(org, "9876543210", "Rashid Lalu")
        assert first["added"] is True
        assert first["count"] == 1

        second = pg_repo.add_organizer_member(org, "9876543211", "Shanid K")
        assert second["added"] is True
        assert second["count"] == 2

        # Same phone again — name updated, count unchanged.
        dup = pg_repo.add_organizer_member(org, "9876543210", "Rashid L")
        assert dup["added"] is False
        assert dup["count"] == 2
        member = pg_repo.get_organizer_member(org, "9876543210")
        assert member["name"] == "Rashid L"
    finally:
        pg_repo.clear_organizer_members(org)


def test_manage_organizer_members_list_update_delete():
    """Manage page: list is name-ordered, edit updates name/phone, a
    phone change to an existing number is refused, delete removes one."""
    from app.data import pg_repo

    org = f"test-org-{uuid.uuid4().hex[:8]}"
    try:
        pg_repo.add_organizer_member(org, "9876543210", "Zahir Khan")
        pg_repo.add_organizer_member(org, "9876543211", "Anas P")

        listed = pg_repo.list_organizer_members(org)
        assert [m["name"] for m in listed] == ["Anas P", "Zahir Khan"]

        # Edit the name only.
        updated = pg_repo.update_organizer_member(
            org, "9876543210", "Zahir K", "9876543210")
        assert updated["name"] == "Zahir K"
        assert updated["phone_normalized"] == "9876543210"

        # Move to a new number — created_at is kept (same person).
        created = pg_repo.get_organizer_member(org, "9876543210")["created_at"]
        moved = pg_repo.update_organizer_member(
            org, "9876543210", "Zahir K", "9876543212")
        assert moved["phone_normalized"] == "9876543212"
        assert moved["created_at"] == created
        assert pg_repo.get_organizer_member(org, "9876543210") is None

        # Moving onto a number already on the list is refused.
        with pytest.raises(ValueError):
            pg_repo.update_organizer_member(
                org, "9876543212", "Zahir K", "9876543211")

        # Delete one — the other stays.
        result = pg_repo.delete_organizer_member(org, "9876543212")
        assert result["count"] == 1
        assert pg_repo.get_organizer_member(org, "9876543211")["name"] == "Anas P"
    finally:
        pg_repo.clear_organizer_members(org)


def test_operator_undo_last_bid_restores_previous(auction_fixture):
    """Issue #94: undo reverts the last bid call and restores state."""
    from app.data import pg_repo

    eid = auction_fixture["event_id"]
    tid = auction_fixture["team_id"]
    p1 = auction_fixture["p1"]

    pg_repo.update_event(eid, {"status": "in_progress"})
    pg_repo.upsert_auction_state(eid, {"status": "in_progress", "timer_duration": 60})
    pg_repo.set_next_player(eid, p1)
    first = pg_repo.place_bid_atomic(
        player_id=p1, event_id=eid, team_id=tid, team_name="Tigers", amount=10000
    )
    second = pg_repo.place_bid_atomic(
        player_id=p1, event_id=eid, team_id=tid, team_name="Tigers", amount=15000
    )

    undone = pg_repo.undo_last_bid_atomic(eid, p1)
    assert undone["undone_bid"]["id"] == second["id"]
    assert undone["undone_bid"]["amount"] == 15000
    assert undone["current_bid"] == 10000
    assert undone["current_team_id"] == tid
    state = pg_repo.get_auction_state(eid)
    assert state["current_bid"] == 10000
    assert [b["amount"] for b in state["bid_history"]] == [10000]

    undone = pg_repo.undo_last_bid_atomic(eid, p1)
    assert undone["undone_bid"]["id"] == first["id"]
    assert undone["current_bid"] is None
    assert undone["current_team_id"] is None
    state = pg_repo.get_auction_state(eid)
    assert state["current_bid"] is None
    assert state["bid_history"] == []

    with pytest.raises(ValueError):
        pg_repo.undo_last_bid_atomic(eid, p1)


def test_operator_edit_last_bid_amount(auction_fixture):
    """Issue #94: manual edit corrects the latest bid amount in state."""
    from app.data import pg_repo

    eid = auction_fixture["event_id"]
    tid = auction_fixture["team_id"]
    p1 = auction_fixture["p1"]
    p2 = auction_fixture["p2"]

    pg_repo.update_event(eid, {"status": "in_progress"})
    pg_repo.upsert_auction_state(eid, {"status": "in_progress", "timer_duration": 60})
    pg_repo.set_next_player(eid, p1)
    first = pg_repo.place_bid_atomic(
        player_id=p1, event_id=eid, team_id=tid, team_name="Tigers", amount=10000
    )
    second = pg_repo.place_bid_atomic(
        player_id=p1, event_id=eid, team_id=tid, team_name="Tigers", amount=15000
    )

    edited = pg_repo.edit_last_bid_atomic(eid, p1, second["id"], 25000)
    assert edited["id"] == second["id"]
    assert edited["amount"] == 25000
    state = pg_repo.get_auction_state(eid)
    assert state["current_bid"] == 25000
    assert [b["amount"] for b in state["bid_history"]] == [10000, 25000]

    # Must stay above the previous bid.
    with pytest.raises(ValueError):
        pg_repo.edit_last_bid_atomic(eid, p1, second["id"], 10000)
    # Only the latest bid for the lot may be edited.
    with pytest.raises(ValueError):
        pg_repo.edit_last_bid_atomic(eid, p1, first["id"], 30000)
    # Must stay within the team's remaining budget (500k).
    with pytest.raises(ValueError):
        pg_repo.edit_last_bid_atomic(eid, p1, second["id"], 600000)

    # A lone bid may not drop below the player's base price (10000).
    pg_repo.set_next_player(eid, p2)
    only = pg_repo.place_bid_atomic(
        player_id=p2, event_id=eid, team_id=tid, team_name="Tigers", amount=10000
    )
    with pytest.raises(ValueError):
        pg_repo.edit_last_bid_atomic(eid, p2, only["id"], 5000)
