"""
PostgreSQL repository used when DATA_BACKEND=postgres.

Returns plain dicts compatible with existing FastAPI / Pydantic code paths.
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import Select, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.data.serializers import (
    auction_state_to_dict,
    bid_to_dict,
    category_to_dict,
    event_schedule_to_dict,
    event_to_dict,
    organizer_member_to_dict,
    payment_to_dict,
    player_to_dict,
    registration_to_dict,
    sponsor_to_dict,
    team_to_dict,
    user_to_dict,
    voucher_to_dict,
)
from app.db.session import get_session_factory
from app.models import (
    AuctionState,
    BankDetails,
    Bid,
    Category,
    Event,
    EventSchedule,
    OrganizerMember,
    PaymentGatewaySettings,
    PaymentOrder,
    Player,
    PlayerRegistration,
    PublicEventBroadcastToken,
    PublicTeamToken,
    Sponsor,
    Team,
    TournamentChecklistTemplate,
    TournamentMatch,
    TournamentNotification,
    TournamentOfficialAccessGrant,
    User,
    Voucher,
)
from app.registration_form import normalize_phone_number


def _session() -> Session:
    return get_session_factory()()


def get_user(uid: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        u = s.get(User, uid)
        return user_to_dict(u) if u else None


def get_user_by_email(email: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        u = s.scalars(select(User).where(User.email == email).limit(1)).first()
        return user_to_dict(u) if u else None


def set_user_team(uid: str, team_id: Optional[str]) -> None:
    with _session() as s:
        u = s.get(User, uid)
        if u:
            u.team_id = team_id
            s.commit()


def upsert_user(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        uid = data.get("uid") or data.get("id")
        u = s.get(User, uid)
        if not u:
            u = User(
                id=uid,
                email=data.get("email") or f"{uid}@unknown.local",
                role=data.get("role") or "event_organizer",
            )
            s.add(u)
        u.email = data.get("email") or u.email
        u.role = data.get("role") or u.role
        u.display_name = data.get("display_name", u.display_name)
        u.mobile_number = data.get("mobile_number", u.mobile_number)
        if "team_id" in data:
            u.team_id = data.get("team_id")
        if data.get("created_at") and not u.created_at:
            # leave as string-parsed later if needed
            pass
        s.commit()
        s.refresh(u)
        return user_to_dict(u)


def list_users(order_desc: bool = True) -> list[dict[str, Any]]:
    with _session() as s:
        q: Select = select(User)
        if order_desc:
            q = q.order_by(User.created_at.desc().nullslast())
        return [user_to_dict(u) for u in s.scalars(q).all()]


def update_user(uid: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        u = s.get(User, uid)
        if not u:
            raise ValueError("User not found")
        for k, v in fields.items():
            if k in ("uid", "id"):
                continue
            if hasattr(u, k):
                setattr(u, k, v)
        s.commit()
        s.refresh(u)
        return user_to_dict(u)


def delete_user(uid: str) -> None:
    with _session() as s:
        u = s.get(User, uid)
        if not u:
            raise ValueError("User not found")
        # Clear team admin link if any
        if u.team_id:
            t = s.get(Team, u.team_id)
            if t and t.admin_uid == uid:
                t.admin_uid = None
                t.admin_email = None
        s.delete(u)
        s.commit()


def list_events_for_user(uid: str, role: str) -> list[dict[str, Any]]:
    with _session() as s:
        q = select(Event).order_by(Event.created_at.desc().nullslast())
        if role == "event_organizer":
            q = q.where(Event.created_by == uid)
        return [event_to_dict(e) for e in s.scalars(q).all()]


def list_all_events() -> list[dict[str, Any]]:
    """All events, for public share pages (no per-user filtering)."""
    with _session() as s:
        q = select(Event).order_by(Event.created_at.desc().nullslast())
        return [event_to_dict(e) for e in s.scalars(q).all()]


def get_event(event_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        e = s.get(Event, event_id)
        return event_to_dict(e) if e else None


def create_event(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        e = Event(
            id=data["id"],
            name=data["name"],
            date=data.get("date"),
            status=data.get("status") or "not_started",
            rules=data.get("rules") or {},
            payment_settings=data.get("payment_settings")
            or {"collect_payment": False, "registration_fee": None},
            description=data.get("description"),
            logo_url=data.get("logo_url"),
            organizer_logo_url=data.get("organizer_logo_url"),
            banner_url=data.get("banner_url"),
            created_at=datetime.now(timezone.utc),
            created_by=data.get("created_by"),
            organizer_name=data.get("organizer_name"),
            organizer_mobile=data.get("organizer_mobile"),
            has_registration_limit=bool(data.get("has_registration_limit")),
            registration_limit=data.get("registration_limit"),
            registration_form_config=data.get("registration_form_config"),
            serial_starting_number=data.get("serial_starting_number") or 1,
            player_card_config=data.get("player_card_config"),
        )
        s.add(e)
        s.commit()
        s.refresh(e)
        return event_to_dict(e)


def update_event(event_id: str, fields: dict[str, Any]) -> None:
    with _session() as s:
        e = s.get(Event, event_id)
        if not e:
            raise ValueError("Event not found")
        for k, v in fields.items():
            if hasattr(e, k):
                setattr(e, k, v)
        s.commit()


def list_categories(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(select(Category).where(Category.event_id == event_id)).all()
        return [category_to_dict(c) for c in rows]


def get_category(category_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        c = s.get(Category, category_id)
        return category_to_dict(c) if c else None


def create_category(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        c = Category(
            id=data["id"],
            event_id=data["event_id"],
            name=data["name"],
            description=data.get("description"),
            min_players=data.get("min_players") or 0,
            max_players=data.get("max_players") or 0,
            color=data.get("color"),
            base_price=data.get("base_price") or 0,
        )
        s.add(c)
        s.commit()
        s.refresh(c)
        return category_to_dict(c)


def update_category(category_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        c = s.get(Category, category_id)
        if not c:
            raise ValueError("Category not found")
        for k, v in fields.items():
            if hasattr(c, k) and k != "id":
                setattr(c, k, v)
        if "base_price" in fields:
            # Mirror firestore behavior: push base_price to players in category
            players = s.scalars(
                select(Player).where(Player.category_id == category_id)
            ).all()
            for p in players:
                p.base_price = fields["base_price"]
        s.commit()
        s.refresh(c)
        return category_to_dict(c)


def delete_category(category_id: str) -> None:
    with _session() as s:
        players = s.scalars(select(Player).where(Player.category_id == category_id)).all()
        for p in players:
            s.delete(p)
        c = s.get(Category, category_id)
        if c:
            s.delete(c)
        s.commit()


def list_teams(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        teams = s.scalars(select(Team).where(Team.event_id == event_id)).all()
        out = []
        for t in teams:
            # Recompute spent like list endpoint does
            sold = s.scalars(
                select(Player).where(
                    Player.sold_to_team_id == t.id, Player.status == "sold"
                )
            ).all()
            spent = sum((p.sold_price or 0) for p in sold)
            t.spent = spent
            t.remaining = t.budget - spent
            t.players_count = len(sold)
            out.append(team_to_dict(t))
        s.commit()
        return out


def get_team(team_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        t = s.get(Team, team_id)
        if not t:
            return None
        sold = s.scalars(
            select(Player).where(Player.sold_to_team_id == t.id, Player.status == "sold")
        ).all()
        spent = sum((p.sold_price or 0) for p in sold)
        t.spent = spent
        t.remaining = t.budget - spent
        t.players_count = len(sold)
        s.commit()
        s.refresh(t)
        return team_to_dict(t)


def create_team(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        budget = data.get("budget") or 0
        t = Team(
            id=data["id"],
            event_id=data["event_id"],
            name=data["name"],
            budget=budget,
            spent=0,
            remaining=budget,
            max_squad_size=data.get("max_squad_size") or 0,
            logo_url=data.get("logo_url"),
            color=data.get("color"),
            admin_uid=data.get("admin_uid"),
            admin_email=data.get("admin_email"),
            players_count=0,
        )
        s.add(t)
        if data.get("admin_uid"):
            u = s.get(User, data["admin_uid"])
            if u:
                u.team_id = t.id
        s.commit()
        s.refresh(t)
        return team_to_dict(t)


def update_team(team_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        t = s.get(Team, team_id)
        if not t:
            raise ValueError("Team not found")
        for k, v in fields.items():
            if hasattr(t, k) and k != "id":
                setattr(t, k, v)
        if "budget" in fields:
            t.remaining = t.budget - (t.spent or 0)
        s.commit()
        s.refresh(t)
        return team_to_dict(t)


def list_players_for_event(
    event_id: str, status: Optional[str] = None
) -> list[dict[str, Any]]:
    """List players for an event. status may be a single value or comma-separated list."""
    with _session() as s:
        q = select(Player).where(Player.event_id == event_id)
        statuses: list[str] = []
        if status:
            statuses = [s.strip().lower() for s in str(status).split(",") if s.strip()]
            if len(statuses) == 1:
                q = q.where(Player.status == statuses[0])
            elif statuses:
                q = q.where(Player.status.in_(statuses))
        # Fallback: players only linked via category
        players = list(s.scalars(q).all())
        if not players:
            cat_ids = [
                c.id
                for c in s.scalars(
                    select(Category).where(Category.event_id == event_id)
                ).all()
            ]
            if cat_ids:
                q2 = select(Player).where(Player.category_id.in_(cat_ids))
                if len(statuses) == 1:
                    q2 = q2.where(Player.status == statuses[0])
                elif statuses:
                    q2 = q2.where(Player.status.in_(statuses))
                players = list(s.scalars(q2).all())
        return [player_to_dict(p) for p in players]


def _serial_start_for_event(s: Session, event_id: Optional[str]) -> int:
    """First serial number for an event (issue #91); 1 when unset."""
    if not event_id:
        return 1
    event = s.get(Event, event_id)
    start = getattr(event, "serial_starting_number", None) if event else None
    return int(start) if start else 1


def _event_player_rows(s: Session, event_id: str) -> list[Player]:
    """Players of an event, by event_id, falling back to the event's
    categories (mirrors list_players_for_event — older rows carry only
    category_id)."""
    rows = list(
        s.scalars(select(Player).where(Player.event_id == event_id)).all()
    )
    if rows:
        return rows
    cat_ids = [
        c.id
        for c in s.scalars(
            select(Category).where(Category.event_id == event_id)
        ).all()
    ]
    if not cat_ids:
        return []
    return list(
        s.scalars(select(Player).where(Player.category_id.in_(cat_ids))).all()
    )


def _max_serial_number(s: Session, event_id: str) -> Optional[int]:
    """Highest stored serial number in the event, or None if none yet."""
    serials = [
        p.serial_number
        for p in _event_player_rows(s, event_id)
        if p.serial_number is not None
    ]
    return max(serials) if serials else None


def _next_serial_number(s: Session, event_id: str) -> int:
    """Next stored serial for the event (issue #91): one past the
    highest already assigned, never below the event's starting number."""
    start = _serial_start_for_event(s, event_id)
    top = _max_serial_number(s, event_id)
    return max(start, top + 1) if top is not None else start


def _serial_lock_key(event_id: str) -> int:
    """Stable 64-bit advisory-lock key for one event's serials."""
    digest = hashlib.sha256(f"player-serial:{event_id}".encode()).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def _acquire_serial_lock(s: Session, event_id: str) -> None:
    """Take the transaction-scoped advisory lock for an event's serials.

    Every serial allocator (approve / create / backfill) takes this lock
    before reading the current max, so two concurrent approvals can
    never read the same max and hand out the same number. The lock is
    held until the transaction commits or rolls back. Different events
    use different keys and never block each other.
    """
    s.execute(
        text("SELECT pg_advisory_xact_lock(:key)"),
        {"key": _serial_lock_key(event_id)},
    )


def _is_serial_conflict(exc: IntegrityError) -> bool:
    """True when an IntegrityError is the (event_id, serial_number)
    unique-constraint violation — the backstop for a writer that
    bypassed the advisory lock (e.g. old code during a rolling
    deploy). Anything else must propagate."""
    orig = getattr(exc, "orig", None)
    name = getattr(getattr(orig, "diag", None), "constraint_name", None)
    if name:
        return name == "uq_players_event_serial"
    return "uq_players_event_serial" in str(orig or exc)


def get_player(player_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        p = s.get(Player, player_id)
        return player_to_dict(p) if p else None


def list_players_for_team(team_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(Player).where(
                Player.sold_to_team_id == team_id, Player.status == "sold"
            )
        ).all()
        return [player_to_dict(p) for p in rows]


def list_players_for_category(category_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(select(Player).where(Player.category_id == category_id)).all()
        return [player_to_dict(p) for p in rows]


def clear_current_players(event_id: str, except_player_id: Optional[str] = None) -> int:
    """Reset CURRENT players for an event to AVAILABLE (except optional id)."""
    with _session() as s:
        q = select(Player).where(
            Player.event_id == event_id, Player.status == "current"
        )
        # Also match via categories if event_id missing on some rows
        players = list(s.scalars(q).all())
        if not players:
            cat_ids = [
                c.id
                for c in s.scalars(
                    select(Category).where(Category.event_id == event_id)
                ).all()
            ]
            if cat_ids:
                players = list(
                    s.scalars(
                        select(Player).where(
                            Player.category_id.in_(cat_ids), Player.status == "current"
                        )
                    ).all()
                )
        fixed = 0
        for p in players:
            if except_player_id and p.id == except_player_id:
                continue
            p.status = "available"
            fixed += 1
        s.commit()
        return fixed


def set_next_player(event_id: str, player_id: str) -> dict[str, Any]:
    """
    Atomically set current player for auction.
    Any previous CURRENT player (not sold/unsold) is moved to on_hold
    so they can be re-auctioned later without counting as available until ready.
    """
    with _session() as s:
        player = s.get(Player, player_id)
        if not player:
            raise ValueError("Player not found")
        if (player.status or "").lower() in ("sold",):
            raise ValueError("Cannot put a sold player on the block")

        # Previous CURRENT players for this event → on_hold (skipped without sale)
        cat_ids = [
            c.id
            for c in s.scalars(select(Category).where(Category.event_id == event_id)).all()
        ]
        if player.event_id:
            currents = list(
                s.scalars(
                    select(Player).where(
                        Player.event_id == event_id, Player.status == "current"
                    )
                ).all()
            )
        elif cat_ids:
            currents = list(
                s.scalars(
                    select(Player).where(
                        Player.category_id.in_(cat_ids), Player.status == "current"
                    )
                ).all()
            )
        else:
            currents = []

        held: list[dict[str, Any]] = []
        for p in currents:
            if p.id != player_id:
                p.status = "on_hold"
                held.append({"player_id": p.id, "player_name": p.name})

        player.status = "current"
        if not player.event_id:
            player.event_id = event_id

        state = s.get(AuctionState, event_id)
        if not state:
            state = AuctionState(
                event_id=event_id,
                status="in_progress",
                timer_duration=60,
            )
            s.add(state)
        now = datetime.now(timezone.utc)
        state.current_player_id = player_id
        state.current_bid = player.base_price or 0
        state.current_team_id = None
        state.current_team_name = None
        state.timer_started_at = now
        # Clear any in-progress selection wheel once a player is on the block
        meta = dict(state.raw_firestore or {}) if isinstance(state.raw_firestore, dict) else {}
        if "spin" in meta:
            meta.pop("spin", None)
            state.raw_firestore = meta

        s.commit()
        return {
            "player_id": player_id,
            "player_name": player.name,
            "base_price": player.base_price or 0,
            "held_players": held,
        }


def _meta_dict(state: AuctionState) -> dict[str, Any]:
    return dict(state.raw_firestore or {}) if isinstance(state.raw_firestore, dict) else {}


def set_spin_state(event_id: str, spin: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Broadcast spinning-wheel selection to control + public boards."""
    with _session() as s:
        state = s.get(AuctionState, event_id)
        if not state:
            state = AuctionState(
                event_id=event_id,
                status="in_progress",
                timer_duration=60,
            )
            s.add(state)
        meta = _meta_dict(state)
        if spin is None:
            meta.pop("spin", None)
        else:
            meta["spin"] = spin
        state.raw_firestore = meta
        s.commit()
        s.refresh(state)
        return auction_state_to_dict(state)


def set_timer_state(event_id: str, timer: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Publish the organizer's countdown (running/paused) for display boards."""
    with _session() as s:
        state = s.get(AuctionState, event_id)
        if not state:
            state = AuctionState(event_id=event_id, status="in_progress", timer_duration=60)
            s.add(state)
        meta = _meta_dict(state)
        if timer is None:
            meta.pop("timer", None)
        else:
            meta["timer"] = timer
        state.raw_firestore = meta
        s.commit()
        s.refresh(state)
        return auction_state_to_dict(state)


def set_display_mode(event_id: str, mode: str) -> dict[str, Any]:
    """Store the organizer-chosen board display mode (player/teams).

    No ``display_mode`` column on AuctionState — it rides in the
    ``raw_firestore`` meta dict, the same way ``last_result``/``spin``/
    ``timer`` do, and ``auction_state_to_dict`` reads it back.
    """
    with _session() as s:
        state = s.get(AuctionState, event_id)
        if not state:
            state = AuctionState(event_id=event_id, status="not_started", timer_duration=60)
            s.add(state)
        meta = _meta_dict(state)
        meta["display_mode"] = mode
        state.raw_firestore = meta
        s.commit()
        s.refresh(state)
        return auction_state_to_dict(state)


def _set_last_result(state: AuctionState, result: dict[str, Any]) -> None:
    """Persist brief sold/unsold snapshot for public boards (12s UI window)."""
    meta = _meta_dict(state)
    meta["last_result"] = {
        **result,
        "at": datetime.now(timezone.utc).isoformat(),
    }
    state.raw_firestore = meta


def mark_player_unsold_atomic(player_id: str, event_id: str) -> dict[str, Any]:
    with _session() as s:
        player = s.get(Player, player_id)
        if not player:
            raise ValueError("Player not found")
        name = player.name
        photo = player.photo_url
        player.status = "unsold"
        state = s.get(AuctionState, event_id)
        if state and state.current_player_id == player_id:
            state.current_player_id = None
            state.current_bid = None
            state.current_team_id = None
            state.current_team_name = None
            _set_last_result(
                state,
                {
                    "type": "unsold",
                    "player_id": player_id,
                    "player_name": name,
                    "photo_url": photo,
                    "team_id": None,
                    "team_name": None,
                    "price": None,
                },
            )
        s.commit()
        return {"player_id": player_id, "player_name": name}


def finalize_bid_atomic(player_id: str, event_id: str) -> dict[str, Any]:
    """Sell to current bidder or mark unsold if no bid."""
    with _session() as s:
        state = s.execute(
            select(AuctionState).where(AuctionState.event_id == event_id).with_for_update()
        ).scalar_one_or_none()
        if not state:
            raise ValueError("Auction state not found")

        player = s.execute(
            select(Player).where(Player.id == player_id).with_for_update()
        ).scalar_one_or_none()
        if not player:
            raise ValueError("Player not found")

        if not state.current_team_id:
            player.status = "unsold"
            _set_last_result(
                state,
                {
                    "type": "unsold",
                    "player_id": player_id,
                    "player_name": player.name,
                    "photo_url": player.photo_url,
                    "team_id": None,
                    "team_name": None,
                    "price": None,
                },
            )
            state.current_player_id = None
            state.current_bid = None
            state.current_team_id = None
            state.current_team_name = None
            s.commit()
            return {"message": "Player marked as unsold", "sold": False}

        price = state.current_bid or 0
        team = s.execute(
            select(Team).where(Team.id == state.current_team_id).with_for_update()
        ).scalar_one_or_none()
        if not team:
            raise ValueError("Team not found")

        player.status = "sold"
        player.sold_to_team_id = team.id
        player.sold_price = price
        team.spent = (team.spent or 0) + price
        team.remaining = team.budget - team.spent
        team.players_count = (team.players_count or 0) + 1

        _set_last_result(
            state,
            {
                "type": "sold",
                "player_id": player_id,
                "player_name": player.name,
                "photo_url": player.photo_url,
                "team_id": team.id,
                "team_name": team.name,
                "team_logo_url": team.logo_url,
                "team_color": team.color,
                "price": price,
            },
        )
        state.current_player_id = None
        state.current_bid = None
        state.current_team_id = None
        state.current_team_name = None
        s.commit()
        return {
            "message": "Bid finalized successfully",
            "sold": True,
            "team_id": team.id,
            "team_name": team.name,
            "price": price,
        }


def create_player(data: dict[str, Any]) -> dict[str, Any]:
    """Create a player, allocating a serial when none is given.

    The serial allocation is serialized per event (advisory lock) and,
    as a backstop, a unique-constraint collision on an auto-allocated
    serial is retried once with a fresh max instead of failing the
    request. An explicitly supplied serial that collides is a caller
    error and is not retried.
    """
    auto_serial = data.get("serial_number") is None
    for attempt in range(2):
        try:
            return _create_player_once(data)
        except IntegrityError as e:
            if not auto_serial or attempt == 1 or not _is_serial_conflict(e):
                raise
            logger.warning(
                "serial conflict on auto-allocated number, retrying once"
            )


def _create_player_once(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        # Ensure event_id from category
        event_id = data.get("event_id")
        if not event_id and data.get("category_id"):
            cat = s.get(Category, data["category_id"])
            if cat:
                event_id = cat.event_id
        # Stored serial (issue #91): honour an explicit number (bulk
        # upload assigns its own sequence), otherwise take the next one
        # for the event. The advisory lock makes the read-max-then-write
        # atomic across concurrent creators.
        serial_number = data.get("serial_number")
        if serial_number is None and event_id:
            _acquire_serial_lock(s, event_id)
            serial_number = _next_serial_number(s, event_id)
        p = Player(
            id=data["id"],
            event_id=event_id,
            category_id=data["category_id"],
            name=data["name"],
            base_price=data.get("base_price") or 0,
            serial_number=serial_number,
            current_price=data.get("current_price"),
            photo_url=data.get("photo_url"),
            age=data.get("age"),
            position=data.get("position"),
            specialty=data.get("specialty"),
            stats=data.get("stats"),
            status=data.get("status") or "available",
            sold_to_team_id=data.get("sold_to_team_id"),
            sold_price=data.get("sold_price"),
            previous_team=data.get("previous_team"),
            cricheroes_link=data.get("cricheroes_link"),
            contact_number=data.get("contact_number"),
            district=data.get("district"),
            identity_proof_url=data.get("identity_proof_url"),
            is_priority=bool(data.get("is_priority")),
            extra_fields=data.get("extra_fields"),
        )
        s.add(p)
        s.commit()
        s.refresh(p)
        return player_to_dict(p)


def update_player(player_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        p = s.get(Player, player_id)
        if not p:
            raise ValueError("Player not found")
        for k, v in fields.items():
            if hasattr(p, k) and k != "id":
                setattr(p, k, v)
        s.commit()
        s.refresh(p)
        return player_to_dict(p)


def delete_player(player_id: str) -> None:
    with _session() as s:
        p = s.get(Player, player_id)
        if p:
            s.delete(p)
            s.commit()


def list_registrations(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(PlayerRegistration).where(PlayerRegistration.event_id == event_id)
        ).all()
        return [registration_to_dict(r) for r in rows]


def count_pending_registrations(event_id: str) -> int:
    with _session() as s:
        rows = s.scalars(
            select(PlayerRegistration).where(
                PlayerRegistration.event_id == event_id,
                PlayerRegistration.status == "pending_approval",
            )
        ).all()
        return len(rows)


def count_players_for_event(event_id: str) -> int:
    return len(list_players_for_event(event_id))


def get_registration(registration_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        r = s.get(PlayerRegistration, registration_id)
        return registration_to_dict(r) if r else None


def _parse_dt(value: Any) -> Optional[datetime]:
    """Accept a datetime or ISO-8601 string (as stored by Firestore-style
    dicts); anything else is None."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    return None


def _new_registration(data: dict[str, Any]) -> PlayerRegistration:
    return PlayerRegistration(
        id=data["id"],
        event_id=data["event_id"],
        status=data.get("status") or "pending_approval",
        registered_at=_parse_dt(data.get("registered_at")) or datetime.now(timezone.utc),
        payment_order_id=data.get("payment_order_id"),
        name=data.get("name"),
        age=data.get("age"),
        position=data.get("position"),
        specialty=data.get("specialty"),
        previous_team=data.get("previous_team"),
        cricheroes_link=data.get("cricheroes_link"),
        contact_number=data.get("contact_number"),
        email=data.get("email"),
        photo_url=data.get("photo_url"),
        district=data.get("district"),
        identity_proof_url=data.get("identity_proof_url"),
        stats=data.get("stats"),
        extra_fields=data.get("extra_fields"),
        voucher_code=data.get("voucher_code"),
        amount_paid=data.get("amount_paid"),
        discount_amount=data.get("discount_amount"),
        original_amount=data.get("original_amount"),
        registration_category=data.get("registration_category"),
        is_member=data.get("is_member"),
    )


def create_registration(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        r = _new_registration(data)
        s.add(r)
        if data.get("payment_order_id"):
            po = s.get(PaymentOrder, data["payment_order_id"])
            if po:
                po.registration_completed = True
                po.registration_id = r.id
        s.commit()
        s.refresh(r)
        return registration_to_dict(r)


def update_registration(registration_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        r = s.get(PlayerRegistration, registration_id)
        if not r:
            raise ValueError("Registration not found")
        for k, v in fields.items():
            if hasattr(r, k) and k != "id":
                setattr(r, k, v)
        s.commit()
        s.refresh(r)
        return registration_to_dict(r)


def approve_registration_atomic(
    registration_id: str,
    *,
    category_id: str,
    base_price: int,
) -> dict[str, Any]:
    """Create player from registration and mark registration approved.

    Serial allocation is serialized per event (advisory lock), so
    parallel bulk approvals can no longer read the same max and hand
    out the same number. As a backstop, a unique-constraint collision
    is retried once with a fresh max instead of failing the request.
    """
    for attempt in range(2):
        try:
            return _approve_registration_atomic_once(
                registration_id, category_id=category_id, base_price=base_price
            )
        except IntegrityError as e:
            if attempt == 1 or not _is_serial_conflict(e):
                raise
            logger.warning(
                "serial conflict on approval %s, retrying once",
                registration_id,
            )


def _approve_registration_atomic_once(
    registration_id: str,
    *,
    category_id: str,
    base_price: int,
) -> dict[str, Any]:
    """Create player from registration and mark registration approved."""
    with _session() as s:
        r = s.get(PlayerRegistration, registration_id)
        if not r:
            raise ValueError("Registration not found")
        cat = s.get(Category, category_id)
        if not cat:
            raise ValueError("Category not found")
        player_id = str(uuid.uuid4())
        # Carry registration extras (custom form fields + email if present on reg)
        extra = dict(r.extra_fields or {})
        if getattr(r, "email", None) and "email" not in extra:
            extra["email"] = r.email
        event_id = r.event_id or cat.event_id
        # Serial allocation is locked per event (see _acquire_serial_lock)
        # before the max is read, so concurrent approvals serialize.
        _acquire_serial_lock(s, event_id)
        p = Player(
            id=player_id,
            event_id=event_id,
            category_id=category_id,
            name=r.name or "Unknown",
            base_price=base_price,
            # Stored serial (issue #91): next number for the event,
            # starting from the event's serial_starting_number.
            serial_number=_next_serial_number(s, event_id),
            age=r.age,
            position=r.position,
            specialty=r.specialty,
            previous_team=r.previous_team,
            cricheroes_link=r.cricheroes_link,
            contact_number=r.contact_number,
            district=r.district,
            identity_proof_url=r.identity_proof_url,
            stats=r.stats,
            status="available",
            photo_url=r.photo_url,
            extra_fields=extra or None,
        )
        s.add(p)
        r.status = "approved"
        r.approved_at = datetime.now(timezone.utc)
        r.player_id = player_id
        s.commit()
        return {
            "player_id": player_id,
            "registration_id": registration_id,
            "serial_number": p.serial_number,
        }


def backfill_serial_numbers(event_id: str) -> dict[str, int]:
    """Assign stored serials to already-approved players (issue #91),
    and repair duplicate serials.

    Players that already have a unique serial keep it. Unnumbered
    players get the next numbers in approval order (registration
    approved_at, then id for players with no registration). Players
    that SHARE a serial with another player are duplicates: the one
    approved first keeps the number and the rest are renumbered,
    continuing after the highest serial in the event, in approval
    order. Idempotent: re-running assigns only players that are still
    unnumbered or duplicated. The advisory lock serializes this
    against concurrent approvals, so no new duplicate can appear
    while the repair runs.
    """
    with _session() as s:
        _acquire_serial_lock(s, event_id)
        players = _event_player_rows(s, event_id)
        numbered = [p for p in players if p.serial_number is not None]
        unnumbered = [p for p in players if p.serial_number is None]
        # Duplicates: same serial on more than one player. The first in
        # approval order keeps it; the rest are renumbered.
        by_serial: dict[int, list] = {}
        for p in numbered:
            by_serial.setdefault(p.serial_number, []).append(p)
        duplicates = [p for group in by_serial.values() if len(group) > 1 for p in group]
        if not unnumbered and not duplicates:
            return {
                "assigned": 0,
                "repaired": 0,
                "already_numbered": len(numbered),
                "total_players": len(players),
            }
        approved_at: dict[str, Optional[datetime]] = {}
        regs = s.scalars(
            select(PlayerRegistration).where(
                PlayerRegistration.event_id == event_id,
                PlayerRegistration.status == "approved",
                PlayerRegistration.player_id.isnot(None),
            )
        ).all()
        for reg in regs:
            if reg.player_id:
                approved_at[reg.player_id] = reg.approved_at
        far_future = datetime.max.replace(tzinfo=timezone.utc)

        def _order(p):
            return (approved_at.get(p.id) or far_future, p.id)

        # Keepers: the first of each serial in approval order.
        keepers: set[str] = set()
        for group in by_serial.values():
            keepers.add(sorted(group, key=_order)[0].id)
        to_number = [p for p in duplicates if p.id not in keepers] + unnumbered
        to_number.sort(key=_order)
        start = _serial_start_for_event(s, event_id)
        top = max((p.serial_number for p in numbered), default=None)
        nxt = max(start, top + 1) if top is not None else start
        for p in to_number:
            p.serial_number = nxt
            nxt += 1
        s.commit()
        return {
            "assigned": len(to_number),
            "repaired": len(to_number) - len(unnumbered),
            "already_numbered": len(numbered) - (len(to_number) - len(unnumbered)),
            "total_players": len(players),
        }


def make_unsold_available(event_id: str) -> int:
    with _session() as s:
        players = list(
            s.scalars(
                select(Player).where(
                    Player.event_id == event_id, Player.status == "unsold"
                )
            ).all()
        )
        if not players:
            cat_ids = [
                c.id
                for c in s.scalars(
                    select(Category).where(Category.event_id == event_id)
                ).all()
            ]
            if cat_ids:
                players = list(
                    s.scalars(
                        select(Player).where(
                            Player.category_id.in_(cat_ids), Player.status == "unsold"
                        )
                    ).all()
                )
        for p in players:
            p.status = "available"
        s.commit()
        return len(players)


def release_player_atomic(player_id: str) -> dict[str, Any]:
    """Release sold player back to available; refund team purse."""
    with _session() as s:
        player = s.execute(
            select(Player).where(Player.id == player_id).with_for_update()
        ).scalar_one_or_none()
        if not player:
            raise ValueError("Player not found")
        if player.status != "sold":
            raise ValueError("Player is not sold to any team")
        team_id = player.sold_to_team_id
        sold_price = player.sold_price or 0
        if not team_id:
            raise ValueError("Player has no associated team")
        team = s.execute(
            select(Team).where(Team.id == team_id).with_for_update()
        ).scalar_one_or_none()
        if not team:
            raise ValueError("Team not found")
        name = player.name
        team_name = team.name
        player.status = "available"
        player.sold_to_team_id = None
        player.sold_price = None
        team.spent = max(0, (team.spent or 0) - sold_price)
        team.remaining = team.budget - team.spent
        team.players_count = max(0, (team.players_count or 0) - 1)
        s.commit()
        return {
            "player_id": player_id,
            "player_name": name,
            "released_from_team": team_name,
            "refunded_amount": sold_price,
        }


def get_auction_state(event_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        a = s.get(AuctionState, event_id)
        if not a:
            return None
        d = auction_state_to_dict(a)
        # Prefer bids for current player so boards show this lot's call trail
        q = select(Bid).where(Bid.event_id == event_id)
        if a.current_player_id:
            q = q.where(Bid.player_id == a.current_player_id)
        bids = s.scalars(
            q.order_by(Bid.created_at.desc().nullslast()).limit(20)
        ).all()
        d["bid_history"] = list(reversed([bid_to_dict(b) for b in bids]))
        return d


def upsert_auction_state(event_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        a = s.get(AuctionState, event_id)
        if not a:
            a = AuctionState(
                event_id=event_id,
                status=fields.get("status") or "not_started",
                timer_duration=fields.get("timer_duration") or 60,
            )
            s.add(a)
        for k, v in fields.items():
            if hasattr(a, k) and k != "event_id":
                setattr(a, k, v)
        s.commit()
        s.refresh(a)
        return auction_state_to_dict(a)


def place_bid_atomic(
    *,
    player_id: str,
    event_id: str,
    team_id: str,
    team_name: str,
    amount: int,
) -> dict[str, Any]:
    """Transactional bid placement with row locks."""
    with _session() as s:
        # Lock auction state + team
        state = s.execute(
            select(AuctionState).where(AuctionState.event_id == event_id).with_for_update()
        ).scalar_one_or_none()
        if not state:
            raise ValueError("Auction not started")

        team = s.execute(
            select(Team).where(Team.id == team_id).with_for_update()
        ).scalar_one_or_none()
        if not team:
            raise ValueError("Team not found")

        player = s.get(Player, player_id)
        if not player:
            raise ValueError("Player not found")

        current_bid = state.current_bid or 0
        if amount <= current_bid:
            raise ValueError("Bid amount must be higher than current bid")
        if team.remaining < amount:
            raise ValueError("Insufficient budget")

        bid_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        bid = Bid(
            id=bid_id,
            event_id=event_id,
            player_id=player_id,
            team_id=team_id,
            team_name=team_name,
            amount=amount,
            created_at=now,
        )
        s.add(bid)
        state.current_bid = amount
        state.current_team_id = team_id
        state.current_team_name = team_name
        state.timer_started_at = now
        if not state.current_player_id:
            state.current_player_id = player_id
        s.commit()
        return bid_to_dict(bid)


def _latest_bids_for_player(s, *, event_id: str, player_id: str):
    """Bids for one lot, newest first (ties broken by id for stability)."""
    return s.scalars(
        select(Bid)
        .where(Bid.event_id == event_id, Bid.player_id == player_id)
        .order_by(Bid.created_at.desc().nullslast(), Bid.id.desc())
    ).all()


def undo_last_bid_atomic(event_id: str, player_id: str) -> dict[str, Any]:
    """Revert the latest bid for a lot (issue #94 operator undo).

    Deletes the latest bid row and restores the auction state to the
    previous bid (or clears current bid/team when none remains).
    Raises ValueError when there is no bid to undo or no auction state.
    """
    with _session() as s:
        state = s.execute(
            select(AuctionState).where(AuctionState.event_id == event_id).with_for_update()
        ).scalar_one_or_none()
        if not state:
            raise ValueError("Auction not started")
        bids = _latest_bids_for_player(s, event_id=event_id, player_id=player_id)
        if not bids:
            raise ValueError("No bids to undo for this player")
        undone = bids[0]
        s.delete(undone)
        previous = bids[1] if len(bids) > 1 else None
        if previous:
            state.current_bid = previous.amount
            state.current_team_id = previous.team_id
            state.current_team_name = previous.team_name
            state.timer_started_at = previous.created_at
        else:
            state.current_bid = None
            state.current_team_id = None
            state.current_team_name = None
            state.timer_started_at = None
        s.commit()
        return {
            "undone_bid": bid_to_dict(undone),
            "current_bid": state.current_bid,
            "current_team_id": state.current_team_id,
            "current_team_name": state.current_team_name,
        }


def edit_last_bid_atomic(
    event_id: str, player_id: str, bid_id: str, new_amount: int
) -> dict[str, Any]:
    """Correct the amount of the latest bid for a lot (issue #94 manual edit).

    Only the latest bid for the player may be edited, and the new amount
    must stay above the previous bid (or at/above the player's base price
    when it is the only bid) and within the bidding team's remaining
    budget. Raises ValueError otherwise.
    """
    with _session() as s:
        state = s.execute(
            select(AuctionState).where(AuctionState.event_id == event_id).with_for_update()
        ).scalar_one_or_none()
        if not state:
            raise ValueError("Auction not started")
        bids = _latest_bids_for_player(s, event_id=event_id, player_id=player_id)
        if not bids:
            raise ValueError("No bids to edit for this player")
        latest = bids[0]
        if latest.id != bid_id:
            raise ValueError("Only the latest bid for this player can be edited")
        if int(new_amount) <= 0:
            raise ValueError("Bid amount must be a positive integer")
        previous = bids[1] if len(bids) > 1 else None
        if previous:
            if int(new_amount) <= previous.amount:
                raise ValueError("Edited bid must be higher than the previous bid")
        else:
            player = s.get(Player, player_id)
            base_price = (player.base_price or 0) if player else 0
            if int(new_amount) < base_price:
                raise ValueError("Edited bid must be at least the player's base price")
        team = s.execute(
            select(Team).where(Team.id == latest.team_id).with_for_update()
        ).scalar_one_or_none()
        if not team:
            raise ValueError("Team not found")
        if team.remaining < int(new_amount):
            raise ValueError("Insufficient team budget")
        latest.amount = int(new_amount)
        state.current_bid = int(new_amount)
        state.current_team_id = latest.team_id
        state.current_team_name = latest.team_name
        s.commit()
        return bid_to_dict(latest)


def sell_player_atomic(
    *,
    player_id: str,
    team_id: str,
    price: int,
    event_id: str,
) -> dict[str, Any]:
    """Transactional sell: player + team purse + clear auction state."""
    with _session() as s:
        player = s.execute(
            select(Player).where(Player.id == player_id).with_for_update()
        ).scalar_one_or_none()
        if not player:
            raise ValueError("Player not found")
        if player.status not in ("available", "current"):
            raise ValueError("Player not available for sale")

        team = s.execute(
            select(Team).where(Team.id == team_id).with_for_update()
        ).scalar_one_or_none()
        if not team:
            raise ValueError("Team not found")
        if team.remaining < price:
            raise ValueError("Team has insufficient budget")

        player.status = "sold"
        player.sold_to_team_id = team_id
        player.sold_price = price

        team.spent = (team.spent or 0) + price
        team.remaining = team.budget - team.spent
        team.players_count = (team.players_count or 0) + 1

        state = s.execute(
            select(AuctionState).where(AuctionState.event_id == event_id).with_for_update()
        ).scalar_one_or_none()
        if state and state.current_player_id == player_id:
            _set_last_result(
                state,
                {
                    "type": "sold",
                    "player_id": player_id,
                    "player_name": player.name,
                    "photo_url": player.photo_url,
                    "team_id": team_id,
                    "team_name": team.name,
                    "team_logo_url": team.logo_url,
                    "team_color": team.color,
                    "price": price,
                },
            )
            state.current_player_id = None
            state.current_bid = None
            state.current_team_id = None
            state.current_team_name = None

        s.commit()
        return {
            "player": player_to_dict(player),
            "team": team_to_dict(team),
        }


def list_sponsors(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(select(Sponsor).where(Sponsor.event_id == event_id)).all()
        return [sponsor_to_dict(x) for x in rows]


def create_sponsor(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        sp = Sponsor(
            id=data["id"],
            event_id=data["event_id"],
            name=data["name"],
            description=data.get("description"),
            logo_url=data.get("logo_url"),
            website=data.get("website"),
            contact_email=data.get("contact_email"),
            contact_phone=data.get("contact_phone"),
            address=data.get("address"),
            sponsorship_amount=data.get("sponsorship_amount"),
            tier=data.get("tier") or "bronze",
            is_active=bool(data.get("is_active", True)),
            created_at=datetime.now(timezone.utc),
        )
        s.add(sp)
        s.commit()
        s.refresh(sp)
        return sponsor_to_dict(sp)


def get_sponsor(sponsor_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        sp = s.get(Sponsor, sponsor_id)
        return sponsor_to_dict(sp) if sp else None


def update_sponsor(sponsor_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        sp = s.get(Sponsor, sponsor_id)
        if not sp:
            raise ValueError("Sponsor not found")
        for k, v in fields.items():
            if hasattr(sp, k) and k != "id":
                setattr(sp, k, v)
        s.commit()
        s.refresh(sp)
        return sponsor_to_dict(sp)


def delete_sponsor(sponsor_id: str) -> None:
    with _session() as s:
        sp = s.get(Sponsor, sponsor_id)
        if not sp:
            raise ValueError("Sponsor not found")
        s.delete(sp)
        s.commit()


def save_event_schedule(
    event_id: str, conditions: dict[str, Any], schedule: dict[str, Any]
) -> dict[str, Any]:
    """Save (upsert) the event's match schedule — one row per event."""
    now = datetime.now(timezone.utc)
    with _session() as s:
        row = s.scalars(
            select(EventSchedule).where(EventSchedule.event_id == event_id)
        ).first()
        if row is None:
            row = EventSchedule(
                id=str(uuid.uuid4()),
                event_id=event_id,
                conditions=conditions,
                schedule=schedule,
                created_at=now,
                updated_at=now,
            )
            s.add(row)
        else:
            row.conditions = conditions
            row.schedule = schedule
            row.updated_at = now
        s.commit()
        s.refresh(row)
        return event_schedule_to_dict(row)


def get_event_schedule(event_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        row = s.scalars(
            select(EventSchedule).where(EventSchedule.event_id == event_id)
        ).first()
        return event_schedule_to_dict(row) if row else None


def delete_event_schedule(event_id: str) -> None:
    with _session() as s:
        row = s.scalars(
            select(EventSchedule).where(EventSchedule.event_id == event_id)
        ).first()
        if not row:
            raise ValueError("Schedule not found")
        s.delete(row)
        s.commit()



# --- Tournament conduction (KGRA modules) ---
# Match / notification records are document-shaped: the full record
# lives in the JSONB `data` column, identical to the Firestore
# document, so both backends return exactly the same shape.

def list_tournament_matches(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(TournamentMatch)
            .where(TournamentMatch.event_id == event_id)
            .order_by(TournamentMatch.match_number)
        ).all()
        return [dict(r.data or {}) for r in rows]


def get_tournament_match(event_id: str, match_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        row = s.get(TournamentMatch, match_id)
        if not row or row.event_id != event_id:
            return None
        return dict(row.data or {})


def save_tournament_match(match: dict[str, Any]) -> dict[str, Any]:
    """Upsert one match record (keyed by match id)."""
    now = datetime.now(timezone.utc)
    with _session() as s:
        row = s.get(TournamentMatch, match["id"])
        if row is None:
            row = TournamentMatch(
                id=match["id"],
                event_id=match["event_id"],
                match_number=match.get("match_number") or 0,
                status=match.get("status") or "scheduled",
                data=match,
                created_at=now,
                updated_at=now,
            )
            s.add(row)
        else:
            row.match_number = match.get("match_number") or row.match_number
            row.status = match.get("status") or row.status
            row.data = match
            row.updated_at = now
        s.commit()
        return dict(match)


def replace_tournament_matches(
    event_id: str, matches: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Replace all of an event's matches (force regeneration).

    Prepared notification templates for the old fixtures go too —
    they name matches that no longer exist.
    """
    now = datetime.now(timezone.utc)
    with _session() as s:
        for row in s.scalars(
            select(TournamentOfficialAccessGrant).where(
                TournamentOfficialAccessGrant.event_id == event_id
            )
        ).all():
            s.delete(row)
        for row in s.scalars(
            select(TournamentNotification).where(
                TournamentNotification.event_id == event_id
            )
        ).all():
            s.delete(row)
        for row in s.scalars(
            select(TournamentMatch).where(TournamentMatch.event_id == event_id)
        ).all():
            s.delete(row)
        s.flush()
        for match in matches:
            s.add(
                TournamentMatch(
                    id=match["id"],
                    event_id=event_id,
                    match_number=match.get("match_number") or 0,
                    status=match.get("status") or "scheduled",
                    data=match,
                    created_at=now,
                    updated_at=now,
                )
            )
        s.commit()
        return [dict(m) for m in matches]


def get_checklist_template(event_id: str) -> Optional[list[dict[str, Any]]]:
    with _session() as s:
        row = s.scalars(
            select(TournamentChecklistTemplate).where(
                TournamentChecklistTemplate.event_id == event_id
            )
        ).first()
        return list(row.items or []) if row else None


def save_checklist_template(
    event_id: str, items: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    with _session() as s:
        row = s.scalars(
            select(TournamentChecklistTemplate).where(
                TournamentChecklistTemplate.event_id == event_id
            )
        ).first()
        if row is None:
            row = TournamentChecklistTemplate(
                id=str(uuid.uuid4()),
                event_id=event_id,
                items=items,
                created_at=now,
                updated_at=now,
            )
            s.add(row)
        else:
            row.items = items
            row.updated_at = now
        s.commit()
        return list(items)


def list_tournament_notifications(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(TournamentNotification)
            .where(TournamentNotification.event_id == event_id)
            .order_by(TournamentNotification.created_at)
        ).all()
        return [dict(r.data or {}) for r in rows]


def save_tournament_notifications(
    event_id: str, notifications: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Upsert prepared notification templates (deterministic ids, so
    re-recording a toss/result updates the one template).

    PREPARATION ONLY — status is always "gated"; nothing sends these.
    """
    now = datetime.now(timezone.utc)
    with _session() as s:
        for notif in notifications:
            row = s.get(TournamentNotification, notif["id"])
            if row is None:
                s.add(
                    TournamentNotification(
                        id=notif["id"],
                        event_id=event_id,
                        match_id=notif.get("match_id"),
                        kind=notif.get("kind") or "",
                        data=notif,
                        created_at=now,
                    )
                )
            else:
                # Keep the original created_at in the stored record.
                merged = dict(notif)
                merged["created_at"] = (row.data or {}).get(
                    "created_at", notif.get("created_at")
                )
                row.match_id = notif.get("match_id")
                row.kind = notif.get("kind") or row.kind
                row.data = merged
        s.commit()
        return [dict(n) for n in notifications]


def list_official_access_grants(
    event_id: str, match_id: str
) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(TournamentOfficialAccessGrant)
            .where(
                TournamentOfficialAccessGrant.event_id == event_id,
                TournamentOfficialAccessGrant.match_id == match_id,
            )
            .order_by(TournamentOfficialAccessGrant.created_at)
        ).all()
        return [dict(r.data or {}) for r in rows]


def get_official_access_grant_by_token_hash(
    token_hash: str,
) -> Optional[dict[str, Any]]:
    with _session() as s:
        row = s.scalars(
            select(TournamentOfficialAccessGrant).where(
                TournamentOfficialAccessGrant.token_hash == token_hash
            )
        ).first()
        return dict(row.data or {}) if row else None


def save_official_access_grant(grant: dict[str, Any]) -> dict[str, Any]:
    """Upsert one grant record (keyed by grant id)."""
    now = datetime.now(timezone.utc)
    with _session() as s:
        row = s.get(TournamentOfficialAccessGrant, grant["id"])
        if row is None:
            row = TournamentOfficialAccessGrant(
                id=grant["id"],
                event_id=grant["event_id"],
                match_id=grant["match_id"],
                role=grant.get("role") or "",
                token_hash=grant.get("token_hash") or "",
                data=grant,
                created_at=now,
                updated_at=now,
            )
            s.add(row)
        else:
            row.role = grant.get("role") or row.role
            row.data = grant
            row.updated_at = now
        s.commit()
        return dict(grant)


def delete_official_access_grants_for_event(event_id: str) -> None:
    """Force-regenerating matches kills every grant for the event —
    they point at match ids that no longer exist."""
    with _session() as s:
        for row in s.scalars(
            select(TournamentOfficialAccessGrant).where(
                TournamentOfficialAccessGrant.event_id == event_id
            )
        ).all():
            s.delete(row)
        s.commit()


def get_payment(order_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        p = s.get(PaymentOrder, order_id)
        return payment_to_dict(p) if p else None


def create_payment(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        p = PaymentOrder(
            order_id=data["order_id"],
            event_id=data["event_id"],
            customer_name=data.get("customer_name"),
            customer_email=data.get("customer_email"),
            customer_phone=data.get("customer_phone"),
            amount=data.get("amount") or 0,
            currency=data.get("currency") or "INR",
            status=data.get("status") or "PENDING",
            payment_session_id=data.get("payment_session_id"),
            transaction_id=data.get("transaction_id"),
            registration_completed=bool(data.get("registration_completed")),
            registration_id=data.get("registration_id"),
            voucher_code=data.get("voucher_code"),
            original_amount=data.get("original_amount"),
            discount_amount=data.get("discount_amount"),
            registration_category=data.get("registration_category"),
            is_member=data.get("is_member"),
            created_at=_parse_dt(data.get("created_at")) or datetime.now(timezone.utc),
        )
        s.add(p)
        s.commit()
        s.refresh(p)
        return payment_to_dict(p)


def update_payment(order_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        p = s.get(PaymentOrder, order_id)
        if not p:
            raise ValueError("Payment not found")
        for k, v in fields.items():
            if hasattr(p, k) and k != "order_id":
                setattr(p, k, v)
        s.commit()
        s.refresh(p)
        return payment_to_dict(p)


def get_payment_form_data(order_id: str) -> Optional[dict[str, Any]]:
    """Registration form payload saved at order creation (pending-registration
    recovery). Stored under raw_firestore['form_data'] — that JSONB column is
    otherwise unused by the app, so no schema migration is needed."""
    with _session() as s:
        p = s.get(PaymentOrder, order_id)
        if not p or not isinstance(p.raw_firestore, dict):
            return None
        data = p.raw_firestore.get("form_data")
        return data if isinstance(data, dict) else None


def set_payment_form_data(order_id: str, form_data: dict[str, Any]) -> None:
    with _session() as s:
        p = s.get(PaymentOrder, order_id)
        if not p:
            raise ValueError("Payment not found")
        raw = dict(p.raw_firestore) if isinstance(p.raw_firestore, dict) else {}
        raw["form_data"] = form_data
        p.raw_firestore = raw
        s.commit()


def list_payments(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(PaymentOrder).where(PaymentOrder.event_id == event_id)
        ).all()
        return [payment_to_dict(p) for p in rows]


# ---------------------------------------------------------------------------
# Vouchers (issue #40). Codes are scoped to one event and stored upper-cased.
# ---------------------------------------------------------------------------


def create_voucher(data: dict[str, Any]) -> dict[str, Any]:
    """Insert one voucher. Raises ValueError on a code clash for the event
    (the DB unique constraint is the backstop — callers map it to 409)."""
    with _session() as s:
        code = (data.get("code") or "").strip().upper()
        clash = s.scalars(
            select(Voucher).where(
                Voucher.event_id == data["event_id"], Voucher.code == code
            )
        ).first()
        if clash:
            raise ValueError("Voucher code already exists for this event")
        v = Voucher(
            id=data.get("id") or str(uuid.uuid4()),
            event_id=data["event_id"],
            code=code,
            type=data["type"],
            value=data.get("value"),
            max_uses=data.get("max_uses"),
            used_count=0,
            active=data.get("active", True),
            expires_at=_parse_dt(data.get("expires_at")),
            created_by=data.get("created_by"),
            created_at=datetime.now(timezone.utc),
            label=data.get("label"),
        )
        s.add(v)
        s.commit()
        s.refresh(v)
        return voucher_to_dict(v)


def get_voucher(voucher_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        v = s.get(Voucher, voucher_id)
        return voucher_to_dict(v) if v else None


def get_voucher_by_code(event_id: str, code: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        v = s.scalars(
            select(Voucher).where(
                Voucher.event_id == event_id,
                Voucher.code == (code or "").strip().upper(),
            )
        ).first()
        return voucher_to_dict(v) if v else None


def list_vouchers(event_id: str) -> list[dict[str, Any]]:
    with _session() as s:
        rows = s.scalars(
            select(Voucher)
            .where(Voucher.event_id == event_id)
            .order_by(Voucher.created_at.desc().nullslast())
        ).all()
        return [voucher_to_dict(v) for v in rows]


def update_voucher(voucher_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    allowed = {"active", "max_uses", "expires_at", "label", "type", "value"}
    with _session() as s:
        v = s.get(Voucher, voucher_id)
        if not v:
            raise ValueError("Voucher not found")
        for k, val in fields.items():
            if k not in allowed or k == "id":
                continue
            if k == "expires_at":
                val = _parse_dt(val)
            setattr(v, k, val)
        s.commit()
        s.refresh(v)
        return voucher_to_dict(v)


def delete_voucher(voucher_id: str) -> None:
    with _session() as s:
        v = s.get(Voucher, voucher_id)
        if not v:
            raise ValueError("Voucher not found")
        s.delete(v)
        s.commit()


def _check_voucher_usable_locked(v: Voucher, event_id: str) -> None:
    """Re-validate a row-locked voucher inside a transaction. Raises
    ValueError with the failure reason; the cap is enforced here, under
    the row lock, so two concurrent redemptions cannot both pass."""
    if v.event_id != event_id:
        raise ValueError("Voucher does not belong to this event")
    if v.active is False:
        raise ValueError("Voucher is inactive")
    if v.expires_at is not None:
        expires = v.expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) >= expires:
            raise ValueError("Voucher code has expired")
    if v.max_uses is not None and v.used_count >= v.max_uses:
        raise ValueError("Voucher fully used")


def consume_voucher_and_create_registration(
    voucher_id: str, registration_data: dict[str, Any], payment_data: dict[str, Any]
) -> dict[str, Any]:
    """Full-voucher redemption, atomic: lock the voucher row, re-check the
    cap, increment used_count, insert the registration AND the zero-amount
    VOUCHER payment row in one transaction. Raises ValueError if the
    voucher is missing, invalid, expired or fully used — nothing is
    written in that case."""
    with _session() as s:
        v = s.execute(
            select(Voucher).where(Voucher.id == voucher_id).with_for_update()
        ).scalar_one_or_none()
        if not v:
            raise ValueError("Voucher not found")
        _check_voucher_usable_locked(v, registration_data["event_id"])
        v.used_count += 1
        reg = _new_registration(registration_data)
        s.add(reg)
        pay = PaymentOrder(
            order_id=payment_data["order_id"],
            event_id=payment_data["event_id"],
            customer_name=payment_data.get("customer_name"),
            customer_email=payment_data.get("customer_email"),
            customer_phone=payment_data.get("customer_phone"),
            amount=payment_data.get("amount") or 0,
            currency=payment_data.get("currency") or "INR",
            status=payment_data.get("status") or "VOUCHER",
            registration_completed=True,
            registration_id=reg.id,
            voucher_code=payment_data.get("voucher_code"),
            original_amount=payment_data.get("original_amount"),
            discount_amount=payment_data.get("discount_amount"),
            registration_category=payment_data.get("registration_category"),
            is_member=payment_data.get("is_member"),
            created_at=datetime.now(timezone.utc),
        )
        s.add(pay)
        s.commit()
        s.refresh(reg)
        s.refresh(pay)
        s.refresh(v)
        return {
            "registration": registration_to_dict(reg),
            "payment": payment_to_dict(pay),
            "voucher": voucher_to_dict(v),
        }


def create_registration_with_voucher_consume(
    registration_data: dict[str, Any], voucher_id: Optional[str]
) -> dict[str, Any]:
    """Partial-voucher completion, atomic: insert the registration (and
    mark its payment order completed) in the same transaction that
    consumes one voucher use. The use is consumed at registration
    completion, not at order creation — a player who abandons checkout
    must not burn a use.

    If the voucher row is gone (the organizer deleted it after the order
    was created — deletion is only allowed while unused), the registration
    still completes: the money was already taken, and stranding a paid
    player would be worse than a missing consume. A cap hit, however,
    raises ValueError("Voucher fully used") and nothing is written.
    """
    with _session() as s:
        reg = _new_registration(registration_data)
        s.add(reg)
        if registration_data.get("payment_order_id"):
            po = s.get(PaymentOrder, registration_data["payment_order_id"])
            if po:
                po.registration_completed = True
                po.registration_id = reg.id
        if voucher_id:
            v = s.execute(
                select(Voucher).where(Voucher.id == voucher_id).with_for_update()
            ).scalar_one_or_none()
            if v is not None:
                _check_voucher_usable_locked(v, registration_data["event_id"])
                v.used_count += 1
        s.commit()
        s.refresh(reg)
        return registration_to_dict(reg)


# ---------------------------------------------------------------------------
# Organizer members (issue #57). One list per organizer (their events'
# created_by uid), shared across all their events. Phones are stored
# normalised to 10 digits; matching is by phone only.
# ---------------------------------------------------------------------------


def get_organizer_member(organizer_id: str, phone_normalized: str) -> Optional[dict[str, Any]]:
    """One listed member by (organizer, normalized phone), or None."""
    if not phone_normalized:
        return None
    with _session() as s:
        m = s.scalars(
            select(OrganizerMember).where(
                OrganizerMember.organizer_id == organizer_id,
                OrganizerMember.phone_normalized == phone_normalized,
            )
        ).first()
        return organizer_member_to_dict(m) if m else None


def count_organizer_members(organizer_id: str) -> dict[str, Any]:
    """Member-list size + last update time for an organizer."""
    with _session() as s:
        rows = s.scalars(
            select(OrganizerMember).where(OrganizerMember.organizer_id == organizer_id)
        ).all()
        updated_at = max((r.updated_at for r in rows if r.updated_at), default=None)
        return {
            "count": len(rows),
            "updated_at": updated_at.isoformat() if updated_at else None,
        }


def replace_organizer_members(organizer_id: str, members: list[dict[str, Any]]) -> dict[str, Any]:
    """Replace an organizer's whole member list in one transaction.

    ``members`` are the parsed rows from parse_member_rows (phone already
    normalised, name + details). Re-upload replaces — there is no merge,
    so a stale sheet cannot leave ghost members behind.
    """
    now = datetime.now(timezone.utc)
    with _session() as s:
        s.execute(
            OrganizerMember.__table__.delete().where(
                OrganizerMember.organizer_id == organizer_id
            )
        )
        for m in members:
            s.add(
                OrganizerMember(
                    id=str(uuid.uuid4()),
                    organizer_id=organizer_id,
                    phone_normalized=m["phone"],
                    name=m.get("name") or None,
                    details=m.get("details") or None,
                    created_at=now,
                    updated_at=now,
                )
            )
        s.commit()
        return count_organizer_members(organizer_id)


def clear_organizer_members(organizer_id: str) -> dict[str, Any]:
    """Delete an organizer's whole member list. Returns the new (empty) count."""
    with _session() as s:
        s.execute(
            OrganizerMember.__table__.delete().where(
                OrganizerMember.organizer_id == organizer_id
            )
        )
        s.commit()
        return {"count": 0, "updated_at": None}


def list_organizer_members(organizer_id: str) -> list[dict[str, Any]]:
    """All of an organizer's members, name first, for the manage page."""
    with _session() as s:
        rows = s.scalars(
            select(OrganizerMember)
            .where(OrganizerMember.organizer_id == organizer_id)
            .order_by(
                OrganizerMember.name.asc(),
                OrganizerMember.phone_normalized.asc(),
            )
        ).all()
        return [organizer_member_to_dict(m) for m in rows]


def update_organizer_member(
    organizer_id: str,
    old_phone_normalized: str,
    name: str,
    new_phone_normalized: str,
) -> Optional[dict[str, Any]]:
    """Edit one member's name and/or phone.

    The phone is the member's identity, so changing it moves the row
    to the new number (created_at is kept — same person). Returns the
    updated member, or None when the old phone is not on the list.
    Raises ValueError when the new phone is already on the list under
    a different member.
    """
    now = datetime.now(timezone.utc)
    with _session() as s:
        member = s.scalars(
            select(OrganizerMember).where(
                OrganizerMember.organizer_id == organizer_id,
                OrganizerMember.phone_normalized == old_phone_normalized,
            )
        ).first()
        if not member:
            return None
        if new_phone_normalized != old_phone_normalized:
            clash = s.scalars(
                select(OrganizerMember).where(
                    OrganizerMember.organizer_id == organizer_id,
                    OrganizerMember.phone_normalized == new_phone_normalized,
                )
            ).first()
            if clash:
                raise ValueError("That mobile number is already in your list")
            member.phone_normalized = new_phone_normalized
        member.name = name or member.name
        member.updated_at = now
        s.commit()
        return organizer_member_to_dict(member)


def delete_organizer_member(
    organizer_id: str, phone_normalized: str
) -> dict[str, Any]:
    """Remove one member from the list. Returns the new count."""
    with _session() as s:
        s.execute(
            OrganizerMember.__table__.delete().where(
                OrganizerMember.organizer_id == organizer_id,
                OrganizerMember.phone_normalized == phone_normalized,
            )
        )
        s.commit()
        return count_organizer_members(organizer_id)


def add_organizer_member(
    organizer_id: str, phone_normalized: str, name: str
) -> dict[str, Any]:
    """Add one member (name + phone) to an organizer's list.

    Unlike replace_organizer_members (Excel upload), this APPENDS — it
    never touches the other members. A phone already on the list just
    gets its name updated, so the same number can never appear twice
    (the unique constraint on (organizer_id, phone_normalized) backs
    this up). Returns whether it was a new member plus the new count.
    """
    now = datetime.now(timezone.utc)
    with _session() as s:
        existing = s.scalars(
            select(OrganizerMember).where(
                OrganizerMember.organizer_id == organizer_id,
                OrganizerMember.phone_normalized == phone_normalized,
            )
        ).first()
        if existing:
            existing.name = name or existing.name
            existing.updated_at = now
            added = False
        else:
            s.add(
                OrganizerMember(
                    id=str(uuid.uuid4()),
                    organizer_id=organizer_id,
                    phone_normalized=phone_normalized,
                    name=name or None,
                    details=None,
                    created_at=now,
                    updated_at=now,
                )
            )
            added = True
        s.commit()
        result = count_organizer_members(organizer_id)
        return {"added": added, **result}


def has_prior_registration(organizer_id: str, phone_normalized: str) -> bool:
    """True when this phone has a prior non-rejected registration in any
    of the organizer's events — the "existing player" member source.

    Phones are stored raw on registrations, so the comparison normalises
    each stored number in Python (same precedent as
    _find_payment_for_customer's Python-side filtering in server.py).
    """
    if not phone_normalized:
        return False
    with _session() as s:
        rows = s.execute(
            select(PlayerRegistration.contact_number)
            .join(Event, PlayerRegistration.event_id == Event.id)
            .where(
                Event.created_by == organizer_id,
                PlayerRegistration.status != "rejected",
            )
        ).scalars().all()
        return any(
            normalize_phone_number(p) == phone_normalized for p in rows if p
        )


def validate_public_token(team_id: str, token: str) -> bool:
    with _session() as s:
        row = s.scalars(
            select(PublicTeamToken).where(
                PublicTeamToken.team_id == team_id,
                PublicTeamToken.token == token,
            )
        ).first()
        if not row:
            return False
        if row.expires_at and row.expires_at < datetime.now(timezone.utc):
            return False
        return True


def create_public_token(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        tok = PublicTeamToken(
            id=data.get("id") or str(uuid.uuid4()),
            token=data["token"],
            team_id=data["team_id"],
            expires_at=data.get("expires_at"),
            created_at=datetime.now(timezone.utc),
            created_by=data.get("created_by"),
        )
        s.add(tok)
        s.commit()
        return {
            "id": tok.id,
            "token": tok.token,
            "team_id": tok.team_id,
            "expires_at": tok.expires_at.isoformat() if tok.expires_at else None,
        }


def create_event_broadcast_token(data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        tok = PublicEventBroadcastToken(
            id=data.get("id") or str(uuid.uuid4()),
            token=data["token"],
            event_id=data["event_id"],
            expires_at=data.get("expires_at"),
            created_at=datetime.now(timezone.utc),
            created_by=data.get("created_by"),
            label=data.get("label"),
            revoked=False,
        )
        s.add(tok)
        s.commit()
        return {
            "id": tok.id,
            "token": tok.token,
            "event_id": tok.event_id,
            "expires_at": tok.expires_at.isoformat() if tok.expires_at else None,
            "label": tok.label,
        }


def resolve_event_broadcast_token(token: str) -> Optional[str]:
    """Return event_id if token is valid, else None. Strict validation only."""
    if not token or len(token) < 16:
        return None
    with _session() as s:
        row = s.scalars(
            select(PublicEventBroadcastToken).where(
                PublicEventBroadcastToken.token == token,
                PublicEventBroadcastToken.revoked.is_(False),
            )
        ).first()
        if not row:
            return None
        if row.expires_at and row.expires_at < datetime.now(timezone.utc):
            return None
        return row.event_id


def list_available_team_admins() -> list[dict[str, Any]]:
    with _session() as s:
        users = s.scalars(
            select(User).where(User.role == "team_admin", User.team_id.is_(None))
        ).all()
        return [user_to_dict(u) for u in users]


def _bank_to_dict(b: BankDetails) -> dict[str, Any]:
    return {
        "id": b.id,
        "user_id": b.user_id,
        "bank_name": b.bank_name,
        "account_holder_name": b.account_holder_name,
        "account_number": b.account_number,
        "ifsc_code": b.ifsc_code,
        "swift_code": b.swift_code,
        "branch_name": b.branch_name,
        "upi_id": b.upi_id,
        "created_at": b.created_at.isoformat() if b.created_at else None,
        "updated_at": b.updated_at.isoformat() if b.updated_at else None,
    }


def get_bank_details(user_id: str) -> Optional[dict[str, Any]]:
    with _session() as s:
        b = s.scalars(select(BankDetails).where(BankDetails.user_id == user_id)).first()
        if not b:
            return None
        return _bank_to_dict(b)


def upsert_bank_details(user_id: str, data: dict[str, Any]) -> dict[str, Any]:
    with _session() as s:
        b = s.scalars(select(BankDetails).where(BankDetails.user_id == user_id)).first()
        now = datetime.now(timezone.utc)
        if b:
            b.bank_name = data.get("bank_name", b.bank_name)
            b.account_holder_name = data.get("account_holder_name", b.account_holder_name)
            b.account_number = data.get("account_number", b.account_number)
            b.ifsc_code = data.get("ifsc_code", b.ifsc_code)
            b.swift_code = data.get("swift_code", b.swift_code)
            b.branch_name = data.get("branch_name", b.branch_name)
            b.upi_id = data.get("upi_id", b.upi_id)
            b.updated_at = now
        else:
            b = BankDetails(
                id=data.get("id") or str(uuid.uuid4()),
                user_id=user_id,
                bank_name=data.get("bank_name"),
                account_holder_name=data.get("account_holder_name"),
                account_number=data.get("account_number"),
                ifsc_code=data.get("ifsc_code"),
                swift_code=data.get("swift_code"),
                branch_name=data.get("branch_name"),
                upi_id=data.get("upi_id"),
                created_at=now,
                updated_at=now,
            )
            s.add(b)
        s.commit()
        s.refresh(b)
        return _bank_to_dict(b)


def _gateway_to_dict(g: PaymentGatewaySettings) -> dict[str, Any]:
    return {
        "id": g.id,
        "cashfree_app_id": g.cashfree_app_id,
        "cashfree_secret_key": g.cashfree_secret_key,
        "cashfree_mode": g.cashfree_mode,
        "created_at": g.created_at.isoformat() if g.created_at else None,
        "updated_at": g.updated_at.isoformat() if g.updated_at else None,
        "updated_by": g.updated_by,
    }


def get_payment_gateway_settings() -> Optional[dict[str, Any]]:
    """Load Cashfree settings from Postgres, falling back to env vars for local dev."""
    import os

    with _session() as s:
        g = s.get(PaymentGatewaySettings, "payment_gateway_config")
        if g:
            return _gateway_to_dict(g)

    # Env fallback (local testing without super-admin UI seed)
    app_id = os.getenv("CASHFREE_APP_ID")
    secret = os.getenv("CASHFREE_SECRET_KEY")
    if app_id and secret:
        return {
            "id": "payment_gateway_config",
            "cashfree_app_id": app_id,
            "cashfree_secret_key": secret,
            "cashfree_mode": os.getenv("CASHFREE_MODE", "sandbox"),
            "created_at": None,
            "updated_at": None,
            "updated_by": "env",
        }
    return None


def upsert_payment_gateway_settings(data: dict[str, Any], updated_by: str) -> dict[str, Any]:
    with _session() as s:
        now = datetime.now(timezone.utc)
        g = s.get(PaymentGatewaySettings, "payment_gateway_config")
        if g:
            g.cashfree_app_id = data["cashfree_app_id"]
            g.cashfree_secret_key = data["cashfree_secret_key"]
            g.cashfree_mode = data.get("cashfree_mode") or "sandbox"
            g.updated_at = now
            g.updated_by = updated_by
        else:
            g = PaymentGatewaySettings(
                id="payment_gateway_config",
                cashfree_app_id=data["cashfree_app_id"],
                cashfree_secret_key=data["cashfree_secret_key"],
                cashfree_mode=data.get("cashfree_mode") or "sandbox",
                created_at=now,
                updated_at=now,
                updated_by=updated_by,
            )
            s.add(g)
        s.commit()
        s.refresh(g)
        return _gateway_to_dict(g)


def health_check() -> bool:
    with _session() as s:
        s.execute(select(1))
        return True
