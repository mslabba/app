"""
Official access (private link + PIN per official) end to end.

Fresh test event on an in-memory fake Firestore (live KGRA event
never touched): assign officials, generate link+PIN, wrong PIN
refused + rate limited, correct PIN in, checklist/toss/XI/result/
close with name+role attribution, revoked/expired/regenerated
grants refused, official session refused on organiser endpoints
and on a second match, organiser flow unchanged.

Run: cd backend && export PYTHONPATH=. && .venv/bin/python -m pytest tests/test_official_access.py -v
"""

from __future__ import annotations

import asyncio
import copy
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import HTTPException

import server
from app import official_access
from models import (
    ChecklistTickRequest,
    EventCreate,
    EventRules,
    GenerateMatchesRequest,
    InningsInput,
    MatchOfficials,
    MatchPatchRequest,
    MatchResultRequest,
    OfficialAccessCreateRequest,
    OfficialPinVerifyRequest,
    PlayingXIPlayer,
    PlayingXIRequest,
    SaveScheduleRequest,
    ScheduleConditions,
    ScheduleGroup,
    TeamCreate,
    TossRequest,
)

# Reuse the fake Firestore + scenario shape from the conduction tests.
from test_tournament_conduction import USER, _FakeFirestore, _match, _run


@pytest.fixture()
def scenario(monkeypatch):
    db = _FakeFirestore(
        {"users": [{"id": "org-1", "uid": "org-1", "role": "super_admin"}]}
    )
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "_USE_POSTGRES", False)
    monkeypatch.setattr(server, "_pg", None)

    event = _run(
        server.create_auction(
            EventCreate(name="Official Access Test", date="2027-01-10", rules=EventRules()),
            USER,
        )
    )
    event_id = event.id
    for name in ["Pro A", "Pro B", "Pro C", "Pro D"]:
        _run(server.create_team(
            TeamCreate(name=name, event_id=event_id, budget=250000, max_squad_size=13),
            USER,
        ))
    conditions = ScheduleConditions(
        groups=[ScheduleGroup(name="Pro", teams=["Pro A", "Pro B", "Pro C", "Pro D"])],
        finals_per_group=True,
        matches_per_day=4,
        overs=12,
        start_date="2027-01-10",
        days=2,
        day_start_time="09:00",
        day_end_time="18:00",
    )
    schedule = _run(server.generate_event_schedule(event_id, conditions, USER))
    _run(server.save_event_schedule(
        event_id, SaveScheduleRequest(conditions=conditions, schedule=schedule), USER
    ))
    generated = _run(server.generate_tournament_matches(
        event_id, GenerateMatchesRequest(venue="Test Ground"), USER
    ))
    match = generated["matches"][0]
    _run(server.patch_tournament_match(
        event_id,
        match["id"],
        MatchPatchRequest(officials=MatchOfficials(umpire1="Ravi", scorer="Meena")),
        USER,
    ))
    return {"db": db, "event_id": event_id, "matches": generated["matches"], "match": match}


class _Req:
    """Minimal stand-in for starlette Request (headers only)."""

    def __init__(self, session=None):
        self.headers = {"x-official-session": session} if session else {}


def _create_grant(scenario, role="umpire1", match=None):
    match = match or scenario["match"]
    return _run(server.create_official_access(
        scenario["event_id"], match["id"],
        OfficialAccessCreateRequest(role=role), USER,
    ))


def _verify(token, pin):
    return _run(server.official_access_verify(token, OfficialPinVerifyRequest(pin=pin)))


def _wrong_pin(pin):
    return "000000" if pin != "000000" else "111111"


def test_grant_creation_returns_secret_once_and_stores_hashes(scenario):
    created = _create_grant(scenario)
    assert created["pin"].isdigit() and len(created["pin"]) == 6
    assert created["path"] == f"/official/{created['token']}"
    assert created["grant"]["official_name"] == "Ravi"
    assert created["grant"]["state"] == "active"

    stored = server._list_official_grants(scenario["event_id"], scenario["match"]["id"])
    assert len(stored) == 1
    blob = str(stored)
    assert created["token"] not in blob
    assert stored[0]["token_hash"] == official_access.hash_token(created["token"])
    assert not official_access.verify_pin(stored[0], _wrong_pin(created["pin"]))
    assert official_access.verify_pin(stored[0], created["pin"])

    listed = _run(server.list_official_access(
        scenario["event_id"], scenario["match"]["id"], USER
    ))
    assert listed["grants"][0]["state"] == "active"
    assert "token_hash" not in str(listed) and "pin_hash" not in str(listed)

    # Prepared reminder carries the link, never the PIN, still gated.
    notifs = _run(server.list_tournament_notifications(scenario["event_id"], USER))["notifications"]
    reminder = next(n for n in notifs if n["kind"] == "official_reminder"
                    and n["match_id"] == scenario["match"]["id"])
    assert created["path"] in reminder["message"]
    assert created["pin"] not in reminder["message"]
    assert reminder["status"] == "gated"


def test_grant_requires_assigned_official(scenario):
    with pytest.raises(HTTPException) as exc:
        _create_grant(scenario, role="photographer")
    assert exc.value.status_code == 400
    with pytest.raises(HTTPException) as exc:
        _create_grant(scenario, role="captain")
    assert exc.value.status_code == 400


def test_official_full_walk_with_attribution(scenario):
    created = _create_grant(scenario)
    token, pin = created["token"], created["pin"]

    info = _run(server.official_access_info(token))
    assert info["official_name"] == "Ravi" and info["role_label"] == "Umpire 1"

    with pytest.raises(HTTPException) as exc:
        _verify(token, _wrong_pin(pin))
    assert exc.value.status_code == 401

    session = _verify(token, pin)
    req = _Req(session["session_token"])
    assert session["actor"]["label"] == "Ravi — Umpire 1"
    match = session["match"]

    # Toss + XI + checklist ticks carry name + role.
    out = _run(server.official_record_toss(
        token, TossRequest(winner=match["team_a"], decision="bat", recorded_by="Forged"),
        req,
    ))
    assert out["match"]["toss"]["recorded_by"] == "Ravi — Umpire 1"

    for side in ("team_a", "team_b"):
        out = _run(server.official_set_playing_xi(
            token,
            PlayingXIRequest(
                side=side,
                players=[PlayingXIPlayer(name=f"{side} player {i}") for i in range(1, 12)],
                locked=True,
                locked_by="Forged",
            ),
            req,
        ))
    assert out["match"]["playing_xi"]["team_a"]["locked_by"] == "Ravi — Umpire 1"
    xi_item = next(i for i in out["match"]["checklist"] if i["key"] == "playing_xis_locked")
    assert xi_item["done"] and xi_item["ticked_by"] == "Ravi — Umpire 1"

    # Close refused until every item is ticked.
    with pytest.raises(HTTPException) as exc:
        _run(server.official_close_match(token, req))
    assert exc.value.status_code == 409

    for item in list(out["match"]["checklist"]):
        if not item["done"]:
            out = _run(server.official_tick_checklist(
                token, item["key"], ChecklistTickRequest(ticked_by="Forged"), req
            ))
    ticked = next(i for i in out["match"]["checklist"] if i["key"] == "pitch_ready")
    assert ticked["ticked_by"] == "Ravi — Umpire 1" and ticked["ticked_at"]

    out = _run(server.official_record_result(
        token,
        MatchResultRequest(
            innings=[
                InningsInput(team=match["team_a"], runs=120, wickets=10, overs="10.2"),
                InningsInput(team=match["team_b"], runs=121, wickets=5, overs="11.3"),
            ],
            man_of_match="team_b player 1",
        ),
        req,
    ))
    assert out["match"]["result"]["winner"] == match["team_b"]
    assert out["match"]["result_entered_by"] == "Ravi — Umpire 1"
    assert out["match"]["man_of_match"] == "team_b player 1"

    out = _run(server.official_close_match(token, req))
    assert out["match"]["closed_at"] and out["match"]["closed_by"] == "Ravi — Umpire 1"

    # Organiser sees the same record; organiser flow unchanged.
    organiser_view = _run(server.get_tournament_match(
        scenario["event_id"], scenario["match"]["id"], USER
    ))
    assert organiser_view["closed_by"] == "Ravi — Umpire 1"


def test_pin_rate_limit_locks_after_five(scenario):
    created = _create_grant(scenario)
    token, pin = created["token"], created["pin"]
    for _ in range(4):
        with pytest.raises(HTTPException) as exc:
            _verify(token, _wrong_pin(pin))
        assert exc.value.status_code == 401
    with pytest.raises(HTTPException) as exc:
        _verify(token, _wrong_pin(pin))
    assert exc.value.status_code == 429
    # Even the correct PIN is refused during the lock.
    with pytest.raises(HTTPException) as exc:
        _verify(token, pin)
    assert exc.value.status_code == 429

    listed = _run(server.list_official_access(
        scenario["event_id"], scenario["match"]["id"], USER
    ))
    assert listed["grants"][0]["pin_locked"] is True


def test_revoke_regenerate_and_name_change_kill_old_link(scenario):
    first = _create_grant(scenario)
    session = _verify(first["token"], first["pin"])

    # Regenerate: old link + session die, new one works.
    second = _create_grant(scenario)
    assert second["token"] != first["token"]
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info(first["token"]))
    assert exc.value.status_code == 410
    with pytest.raises(HTTPException):
        _run(server.official_get_match(first["token"], _Req(session["session_token"])))
    assert _verify(second["token"], second["pin"])["actor"]["name"] == "Ravi"

    # Revoke.
    out = _run(server.revoke_official_access(
        scenario["event_id"], scenario["match"]["id"], "umpire1", USER
    ))
    assert out["revoked"] == 1
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info(second["token"]))
    assert exc.value.status_code == 410

    # Changing the assigned name revokes that role's grant.
    third = _create_grant(scenario)
    _run(server.patch_tournament_match(
        scenario["event_id"], scenario["match"]["id"],
        MatchPatchRequest(officials=MatchOfficials(umpire1="Suresh")), USER,
    ))
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info(third["token"]))
    assert exc.value.status_code == 410


def test_expired_grant_refused(scenario):
    created = _create_grant(scenario)
    grant = server._grant_by_token(created["token"])
    grant["expires_at"] = (
        datetime.now(timezone.utc) - timedelta(hours=1)
    ).isoformat()
    server._save_official_grant(grant)
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info(created["token"]))
    assert exc.value.status_code == 410

    # Closed + 24h grace: a grant created before close expires a day
    # after closing even inside the 30-day cap.
    created2 = _create_grant(scenario, role="scorer")
    match = server._load_tournament_match(scenario["event_id"], scenario["match"]["id"])
    match["closed_at"] = (
        datetime.now(timezone.utc) - timedelta(hours=25)
    ).isoformat()
    server._save_tournament_match(match)
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info(created2["token"]))
    assert exc.value.status_code == 410


def test_official_session_scoped_to_one_match(scenario):
    created = _create_grant(scenario)
    session = _verify(created["token"], created["pin"])
    req = _Req(session["session_token"])

    # No session / wrong session refused.
    with pytest.raises(HTTPException) as exc:
        _run(server.official_get_match(created["token"], _Req()))
    assert exc.value.status_code == 401
    with pytest.raises(HTTPException) as exc:
        _run(server.official_get_match(created["token"], _Req("not-a-session")))
    assert exc.value.status_code == 401

    # The session only ever returns the grant's match.
    out = _run(server.official_get_match(created["token"], req))
    assert out["match"]["id"] == scenario["match"]["id"]

    # A second match's grant is a different scope: its session does
    # not open the first match's link.
    other = scenario["matches"][1]
    _run(server.patch_tournament_match(
        scenario["event_id"], other["id"],
        MatchPatchRequest(officials=MatchOfficials(umpire1="Ravi")), USER,
    ))
    other_grant = _create_grant(scenario, match=other)
    other_session = _verify(other_grant["token"], other_grant["pin"])
    with pytest.raises(HTTPException) as exc:
        _run(server.official_get_match(
            created["token"], _Req(other_session["session_token"])
        ))
    assert exc.value.status_code == 401
    out = _run(server.official_get_match(
        other_grant["token"], _Req(other_session["session_token"])
    ))
    assert out["match"]["id"] == other["id"]

    # Organiser endpoints still require the organiser account: an
    # official session is not a Firebase token, and the handlers
    # check ownership. A non-owner user is refused everywhere.
    outsider = {"uid": "outsider", "role": "event_organizer", "display_name": "Out"}
    # check_event_ownership: super_admin bypass only; outsider does
    # not own the event (created_by is org-1 via create handler).
    event_doc = scenario["db"].collection("events").document(scenario["event_id"]).get()
    if event_doc.to_dict().get("created_by") != "outsider":
        for call in (
            lambda: server.list_tournament_matches(scenario["event_id"], outsider),
            lambda: server.patch_tournament_match(
                scenario["event_id"], scenario["match"]["id"],
                MatchPatchRequest(officials=MatchOfficials(umpire1="X")), outsider,
            ),
            lambda: server.put_checklist_template(
                scenario["event_id"],
                server.ChecklistTemplateRequest(items=[]), outsider,
            ),
            lambda: server.abandon_match(
                scenario["event_id"], scenario["match"]["id"], None, outsider
            ),
            lambda: server.create_official_access(
                scenario["event_id"], scenario["match"]["id"],
                OfficialAccessCreateRequest(role="umpire1"), outsider,
            ),
        ):
            with pytest.raises(HTTPException) as exc:
                _run(call())
            assert exc.value.status_code in (403, 404)


def test_unknown_token_is_plain_404(scenario):
    with pytest.raises(HTTPException) as exc:
        _run(server.official_access_info("no-such-token"))
    assert exc.value.status_code == 404
