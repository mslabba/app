"""
Tournament conduction (KGRA modules) end to end through the handlers.

Builds a FRESH test event through the backend's own create handlers
(event, 8 teams, generated + saved KGRA-shape schedule: Pro + Legend,
4 teams each, round robin, final per group, 12 overs, 4 days) on an
in-memory fake Firestore — the live KGRA event is never touched —
then walks matches through toss, playing XIs, checklist, result,
points table/NRR, abandon, tie and the public tournament page.

Notifications are asserted to be prepared templates only: every
record status "gated", nothing sent (there is no sending path).

Run: cd backend && export PYTHONPATH=. && .venv/bin/python -m pytest tests/test_tournament_conduction.py -v
"""

from __future__ import annotations

import asyncio
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import HTTPException

import server
from app import tournament
from models import (
    ChecklistTemplateRequest,
    ChecklistTickRequest,
    EventCreate,
    EventRules,
    GeneratedSchedule,
    GenerateMatchesRequest,
    InningsInput,
    MatchAbandonRequest,
    MatchOfficials,
    MatchPatchRequest,
    MatchResultRequest,
    MatchStatusRequest,
    PlayingXIPlayer,
    PlayingXIRequest,
    SaveScheduleRequest,
    ScheduleConditions,
    ScheduleGroup,
    TeamCreate,
    TopBatterInput,
    TopBowlerInput,
    TossRequest,
    UpdateScheduleRequest,
)


# ---------------------------------------------------------------- fake Firestore

class _Doc:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = copy.deepcopy(data)
        self.exists = True

    def to_dict(self):
        return copy.deepcopy(self._data)


class _MissingDoc:
    exists = False
    id = None

    def to_dict(self):
        return None


class _Query:
    def __init__(self, docs):
        self._docs = docs

    def where(self, field, _op, value):
        return _Query([d for d in self._docs if d.to_dict().get(field) == value])

    def limit(self, n):
        return _Query(self._docs[:n])

    def stream(self):
        return iter(self._docs)


class _DocRef:
    def __init__(self, collection, doc_id):
        self._collection = collection
        self._doc_id = doc_id

    def get(self):
        data = self._collection._docs.get(self._doc_id)
        return _MissingDoc() if data is None else _Doc(self._doc_id, data)

    def set(self, data):
        self._collection._docs[self._doc_id] = copy.deepcopy(data)

    def update(self, fields):
        self._collection._docs[self._doc_id].update(copy.deepcopy(fields))

    def delete(self):
        self._collection._docs.pop(self._doc_id, None)


class _Collection:
    def __init__(self, docs):
        self._docs = {d["id"]: copy.deepcopy(d) for d in docs}

    def where(self, field, _op, value):
        return _Query(
            [_Doc(i, d) for i, d in self._docs.items() if d.get(field) == value]
        )

    def document(self, doc_id):
        return _DocRef(self, doc_id)

    def stream(self):
        return iter(_Doc(i, d) for i, d in self._docs.items())


class _FakeFirestore:
    def __init__(self, collections):
        self._collections = {
            name: _Collection(docs) for name, docs in collections.items()
        }

    def collection(self, name):
        return self._collections.setdefault(name, _Collection([]))


# ---------------------------------------------------------------- scenario

USER = {"uid": "org-1", "role": "super_admin", "display_name": "Organiser"}
PRO_TEAMS = ["Pro A", "Pro B", "Pro C", "Pro D"]
LEGEND_TEAMS = ["Legend A", "Legend B", "Legend C", "Legend D"]


def _run(coro):
    return asyncio.run(coro)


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
            EventCreate(
                name="KGRA Test Tournament", date="2027-01-10", rules=EventRules()
            ),
            USER,
        )
    )
    event_id = event.id
    team_ids = {}
    for name in PRO_TEAMS + LEGEND_TEAMS:
        team = _run(
            server.create_team(
                TeamCreate(
                    name=name, event_id=event_id, budget=250000, max_squad_size=13
                ),
                USER,
            )
        )
        team_ids[name] = team.id

    conditions = ScheduleConditions(
        groups=[
            ScheduleGroup(name="Pro", teams=PRO_TEAMS),
            ScheduleGroup(name="Legend", teams=LEGEND_TEAMS),
        ],
        finals_per_group=True,
        matches_per_day=4,
        overs=12,
        start_date="2027-01-10",
        days=4,
        day_start_time="09:00",
        day_end_time="18:00",
    )
    schedule = _run(server.generate_event_schedule(event_id, conditions, USER))
    _run(
        server.save_event_schedule(
            event_id,
            SaveScheduleRequest(conditions=conditions, schedule=schedule),
            USER,
        )
    )
    generated = _run(
        server.generate_tournament_matches(
            event_id,
            GenerateMatchesRequest(venue="Salem SRP Ground"),
            USER,
        )
    )
    return {
        "db": db,
        "event_id": event_id,
        "team_ids": team_ids,
        "matches": generated["matches"],
    }


def _match(scenario, number):
    return next(m for m in scenario["matches"] if m["match_number"] == number)


def _checklist_item(match, key):
    return next(i for i in match["checklist"] if i["key"] == key)


# ---------------------------------------------------------------- generation

def test_matches_generated_from_saved_schedule_and_listed_back(scenario):
    event_id = scenario["event_id"]
    assert len(scenario["matches"]) == 14  # 6 + final per group, x2

    listed = _run(server.list_tournament_matches(event_id, USER))["matches"]
    assert [m["match_number"] for m in listed] == list(range(1, 15))

    first = listed[0]
    assert first["group"] == "Pro"
    assert first["stage"] == "group"
    assert first["overs"] == 12
    assert first["venue"] == "Salem SRP Ground"
    assert first["status"] == "scheduled"
    assert first["team_a_id"] == scenario["team_ids"][first["team_a"]]
    assert first["team_b_id"] == scenario["team_ids"][first["team_b"]]
    assert len(first["checklist"]) == 16
    assert all(not i["done"] for i in first["checklist"])
    pre_match = [i["label"] for i in first["checklist"] if i["section"] == "Pre-match"]
    assert "Umpires and scorer present" in pre_match
    assert "Live streaming setup ready" in pre_match
    assert "Commentary ready" in pre_match
    assert "Photographer present" in pre_match
    assert first["officials"] == {
        "umpire1": None,
        "umpire2": None,
        "scorer": None,
        "commentator": None,
        "streaming_operator": None,
        "photographer": None,
    }

    finals = [m for m in listed if m["stage"] == "final"]
    assert len(finals) == 2
    assert {m["team_a"] for m in finals} == {"Winner of Pro", "Winner of Legend"}
    assert all(m["team_a_id"] is None for m in finals)

    one = _run(server.get_tournament_match(event_id, first["id"], USER))
    assert one["id"] == first["id"]


def test_generate_again_conflicts_without_force(scenario):
    with pytest.raises(HTTPException) as exc:
        _run(
            server.generate_tournament_matches(
                scenario["event_id"], GenerateMatchesRequest(), USER
            )
        )
    assert exc.value.status_code == 409

    regenerated = _run(
        server.generate_tournament_matches(
            scenario["event_id"], GenerateMatchesRequest(force=True), USER
        )
    )
    assert regenerated["count"] == 14
    listed = _run(server.list_tournament_matches(scenario["event_id"], USER))
    assert len(listed["matches"]) == 14


def test_generate_without_saved_schedule_is_404(scenario):
    event = _run(
        server.create_auction(
            EventCreate(name="No Schedule", date="2027-01-10", rules=EventRules()),
            USER,
        )
    )
    with pytest.raises(HTTPException) as exc:
        _run(
            server.generate_tournament_matches(
                event.id, GenerateMatchesRequest(), USER
            )
        )
    assert exc.value.status_code == 404


def test_patch_officials_and_final_teams(scenario):
    event_id = scenario["event_id"]
    final = next(m for m in scenario["matches"] if m["stage"] == "final")
    patched = _run(
        server.patch_tournament_match(
            event_id,
            final["id"],
            MatchPatchRequest(
                team_a="Pro A",
                team_b="Pro B",
                officials=MatchOfficials(
                    umpire1="Ump One",
                    scorer="Scorer One",
                    commentator="Commentary One",
                    streaming_operator="Streaming One",
                    photographer="Photo One",
                ),
            ),
            USER,
        )
    )
    assert patched["team_a_id"] == scenario["team_ids"]["Pro A"]
    assert patched["officials"] == {
        "umpire1": "Ump One",
        "umpire2": None,
        "scorer": "Scorer One",
        "commentator": "Commentary One",
        "streaming_operator": "Streaming One",
        "photographer": "Photo One",
    }
    # Read back through the handler, and on the public page payload.
    read_back = _run(server.get_tournament_match(event_id, final["id"], USER))
    assert read_back["officials"] == patched["officials"]
    public = _run(server.get_public_tournament(event_id))
    public_final = next(m for m in public["matches"] if m["id"] == final["id"])
    assert public_final["officials"]["commentator"] == "Commentary One"
    assert public_final["officials"]["streaming_operator"] == "Streaming One"
    assert public_final["officials"]["photographer"] == "Photo One"
    # The prepared (gated) official reminder now names the new roles.
    notifications = _run(server.list_tournament_notifications(event_id, USER))[
        "notifications"
    ]
    reminder = next(
        n
        for n in notifications
        if n["kind"] == "official_reminder" and n["match_id"] == final["id"]
    )
    assert reminder["status"] == "gated"
    assert reminder["recipients"] == [
        "Ump One",
        "Umpire 2",
        "Scorer One",
        "Commentary One",
        "Streaming One",
        "Photo One",
    ]


def test_old_shape_officials_record_still_loads_and_patches(scenario):
    """Matches stored before the new roles existed lack those keys:
    they load as unassigned and a patch preserves existing names."""
    event_id = scenario["event_id"]
    match = _match(scenario, 1)
    stored = scenario["db"].collection("tournament_matches")._docs[match["id"]]
    stored["officials"] = {
        "umpire1": "Old Ump",
        "umpire2": None,
        "scorer": "Old Scorer",
    }

    loaded = _run(server.get_tournament_match(event_id, match["id"], USER))
    assert loaded["officials"]["umpire1"] == "Old Ump"
    assert loaded["officials"].get("commentator") is None
    public = _run(server.get_public_tournament(event_id))
    assert next(m for m in public["matches"] if m["id"] == match["id"])

    patched = _run(
        server.patch_tournament_match(
            event_id,
            match["id"],
            MatchPatchRequest(
                officials=MatchOfficials(photographer="New Photo")
            ),
            USER,
        )
    )
    assert patched["officials"] == {
        "umpire1": "Old Ump",
        "umpire2": None,
        "scorer": "Old Scorer",
        "commentator": None,
        "streaming_operator": None,
        "photographer": "New Photo",
    }


# ---------------------------------------------------------------- schedule editing

def _edited_payload(scenario, mutate):
    saved = _run(server.get_event_schedule(scenario["event_id"], USER))
    edited = copy.deepcopy(saved.schedule.model_dump())
    mutate(edited)
    return UpdateScheduleRequest(
        conditions=saved.conditions, schedule=GeneratedSchedule(**edited)
    )


def test_edited_schedule_saves_reads_back_and_flags_matches(scenario):
    event_id = scenario["event_id"]
    before = _run(server.list_tournament_matches(event_id, USER))["matches"]

    def mutate(edited):
        first = edited["days"][0]["matches"][0]
        first["venue"] = "Edited Ground"
        first["start_time"] = "09:30"
        first["end_time"] = "11:00"
        # Remove the last fixture, add a placeholder fixture instead.
        edited["days"][-1]["matches"].pop()
        edited["days"][-1]["matches"].append(
            {
                "match": 99,
                "day": 4,
                "date": "2027-01-13",
                "group": "Legend",
                "team_a": "Winner SF1",
                "team_b": "Winner SF2",
                "stage": "final",
                "overs": 12,
                "start_time": "16:00",
                "end_time": None,
                "venue": "Edited Ground",
            }
        )

    updated = _run(
        server.update_event_schedule(event_id, _edited_payload(scenario, mutate), USER)
    )
    assert updated.schedule.total_matches == 14
    first = updated.schedule.days[0].matches[0]
    assert first.venue == "Edited Ground"
    assert first.start_time == "09:30"
    last = updated.schedule.days[-1].matches[-1]
    assert last.team_a == "Winner SF1"
    assert last.match == 14
    # Matches were already generated: flagged, not rewritten.
    assert updated.matches_out_of_sync is True
    assert updated.matches_count == 14
    after = _run(server.list_tournament_matches(event_id, USER))["matches"]
    assert after == before

    fetched = _run(server.get_event_schedule(event_id, USER))
    assert fetched.schedule.days[0].matches[0].venue == "Edited Ground"
    assert fetched.schedule.days[-1].matches[-1].team_a == "Winner SF1"


def test_edited_schedule_soft_breach_warns_but_saves(scenario):
    event_id = scenario["event_id"]

    def mutate(edited):
        # Cram six fixtures onto day 1 — over the 4-per-day cap.
        moved = 0
        for day in edited["days"][1:]:
            for match in day["matches"]:
                if moved < 3:
                    match["day"] = 1
                    match["date"] = "2027-01-10"
                    moved += 1

    updated = _run(
        server.update_event_schedule(event_id, _edited_payload(scenario, mutate), USER)
    )
    assert any("over the limit of 4 per day" in w for w in updated.warnings)
    fetched = _run(server.get_event_schedule(event_id, USER))
    assert len(fetched.schedule.days[0].matches) == 6


def test_edited_schedule_rejects_structural_problems(scenario):
    event_id = scenario["event_id"]
    original = _run(server.get_event_schedule(event_id, USER))

    def expect_400(mutate):
        with pytest.raises(HTTPException) as exc:
            _run(
                server.update_event_schedule(
                    event_id, _edited_payload(scenario, mutate), USER
                )
            )
        assert exc.value.status_code == 400

    expect_400(
        lambda e: e["days"][0]["matches"][0].update(
            team_b=e["days"][0]["matches"][0]["team_a"]
        )
    )
    expect_400(lambda e: e["days"][0]["matches"][0].update(date="10-01-2027"))
    expect_400(lambda e: e["days"][0]["matches"][0].update(start_time="25:00"))
    expect_400(
        lambda e: e["days"][0]["matches"][0].update(
            start_time="10:00", end_time="09:00"
        )
    )

    fetched = _run(server.get_event_schedule(event_id, USER))
    assert fetched.schedule.total_matches == original.schedule.total_matches
    assert (
        fetched.schedule.days[0].matches[0].team_a
        == original.schedule.days[0].matches[0].team_a
    )


def test_edited_fresh_schedule_saves_before_any_matches(scenario):
    """Edit a freshly generated (unsaved) schedule, then save it."""
    event = _run(
        server.create_auction(
            EventCreate(name="Fresh Edit", date="2027-01-10", rules=EventRules()),
            USER,
        )
    )
    conditions = ScheduleConditions(
        groups=[ScheduleGroup(name="Pro", teams=PRO_TEAMS)],
        finals_per_group=True,
        matches_per_day=4,
        overs=12,
        start_date="2027-01-10",
        days=2,
        day_start_time="09:00",
        day_end_time="18:00",
    )
    schedule = _run(server.generate_event_schedule(event.id, conditions, USER))
    edited = copy.deepcopy(schedule.model_dump())
    edited["days"][0]["matches"][0]["venue"] = "Fresh Ground"

    updated = _run(
        server.update_event_schedule(
            event.id,
            UpdateScheduleRequest(
                conditions=conditions, schedule=GeneratedSchedule(**edited)
            ),
            USER,
        )
    )
    assert updated.matches_out_of_sync is False
    assert updated.matches_count == 0
    fetched = _run(server.get_event_schedule(event.id, USER))
    assert fetched.schedule.days[0].matches[0].venue == "Fresh Ground"


def test_regenerated_matches_use_fixture_venue(scenario):
    event_id = scenario["event_id"]

    def mutate(edited):
        edited["days"][0]["matches"][0]["venue"] = "Edited Ground"

    _run(server.update_event_schedule(event_id, _edited_payload(scenario, mutate), USER))
    regenerated = _run(
        server.generate_tournament_matches(
            event_id, GenerateMatchesRequest(force=True), USER
        )
    )
    first = regenerated["matches"][0]
    assert first["venue"] == "Edited Ground"
    assert all(m["venue"] is None for m in regenerated["matches"][1:])


# ---------------------------------------------------------------- match walk

def test_full_match_walk_toss_xi_checklist_result_close(scenario):
    event_id = scenario["event_id"]
    match = _match(scenario, 1)
    match_id, team_a, team_b = match["id"], match["team_a"], match["team_b"]

    # Toss: status moves, checklist auto-ticks with who/when.
    match = _run(
        server.record_match_toss(
            event_id,
            match_id,
            TossRequest(winner=team_a, decision="bat", recorded_by="Ump One"),
            USER,
        )
    )
    assert match["status"] == "toss"
    assert match["toss"]["winner"] == team_a
    toss_item = _checklist_item(match, "toss_done")
    assert toss_item["done"] is True
    assert toss_item["ticked_by"] == "Ump One"
    assert toss_item["ticked_at"]

    # Playing XIs: one side locked is not enough.
    xi_a = [PlayingXIPlayer(name="Star Batter")] + [
        PlayingXIPlayer(name=f"{team_a} Player {i}") for i in range(2, 12)
    ]
    xi_b = [PlayingXIPlayer(name="Star Bowler")] + [
        PlayingXIPlayer(name=f"{team_b} Player {i}") for i in range(2, 12)
    ]
    match = _run(
        server.set_match_playing_xi(
            event_id,
            match_id,
            PlayingXIRequest(side="team_a", players=xi_a, locked=True, locked_by="Captain A"),
            USER,
        )
    )
    assert _checklist_item(match, "playing_xis_locked")["done"] is False
    match = _run(
        server.set_match_playing_xi(
            event_id,
            match_id,
            PlayingXIRequest(side="team_b", players=xi_b, locked=True, locked_by="Captain B"),
            USER,
        )
    )
    assert _checklist_item(match, "playing_xis_locked")["done"] is True
    assert match["playing_xi"]["team_a"]["locked_by"] == "Captain A"

    # Live, and no going back to scheduled.
    match = _run(
        server.set_match_status(
            event_id, match_id, MatchStatusRequest(status="live"), USER
        )
    )
    assert match["status"] == "live"
    with pytest.raises(HTTPException) as exc:
        _run(
            server.set_match_status(
                event_id, match_id, MatchStatusRequest(status="scheduled"), USER
            )
        )
    assert exc.value.status_code == 409

    # Result: team_a all out for 120 in 10.2 overs; team_b chases in 11.3.
    match = _run(
        server.record_match_result(
            event_id,
            match_id,
            MatchResultRequest(
                innings=[
                    InningsInput(team=team_a, runs=120, wickets=10, overs=10.2),
                    InningsInput(team=team_b, runs=121, wickets=5, overs=11.3),
                ],
                man_of_match="Star Batter",
                top_batter=TopBatterInput(name="Star Batter", runs=68),
                top_bowler=TopBowlerInput(name="Star Bowler", wickets=3),
            ),
            USER,
        )
    )
    assert match["status"] == "completed"
    assert match["result"]["winner"] == team_b
    assert match["result"]["margin_text"] == f"{team_b} won by 5 wickets"
    assert match["result"]["points"] == {"team_a": 0, "team_b": 2}
    assert match["innings"][0]["overs_balls"] == 62
    assert _checklist_item(match, "result_entered")["done"] is True
    assert _checklist_item(match, "man_of_match_recorded")["done"] is True

    # Close is refused with the remaining items until all 16 are ticked.
    with pytest.raises(HTTPException) as exc:
        _run(server.close_match(event_id, match_id, USER))
    assert exc.value.status_code == 409
    remaining = exc.value.detail["remaining"]
    remaining_keys = {r["key"] for r in remaining}
    assert "scorecard_signed_off" in remaining_keys
    assert {
        "live_streaming_ready",
        "commentary_ready",
        "photographer_present",
    } <= remaining_keys
    assert "toss_done" not in remaining_keys
    assert all(r["label"] for r in remaining)

    for item in remaining:
        match = _run(
            server.tick_match_checklist_item(
                event_id,
                match_id,
                item["key"],
                ChecklistTickRequest(ticked_by="Scorer One", note="done"),
                USER,
            )
        )
        ticked = _checklist_item(match, item["key"])
        assert ticked["ticked_by"] == "Scorer One"
        assert ticked["ticked_at"]

    match = _run(server.close_match(event_id, match_id, USER))
    assert match["closed_at"]

    # Points table + NRR. All-out innings counts the full 12 overs:
    # team_b scored 121 off 11.3 (69 balls) = 10.522/over, conceded
    # 120 off a full 12 = 10.000/over -> NRR +0.522 (not the 10.2 rate).
    table = _run(server.get_points_table(event_id, USER))
    pro = next(g for g in table["groups"] if g["group"] == "Pro")
    rows = {r["team"]: r for r in pro["rows"]}
    assert rows[team_b]["points"] == 2
    assert rows[team_b]["won"] == 1
    assert rows[team_b]["nrr"] == pytest.approx(0.522, abs=0.001)
    assert rows[team_a]["lost"] == 1
    assert rows[team_a]["nrr"] == pytest.approx(-0.522, abs=0.001)
    assert pro["rows"][0]["team"] == team_b


def test_abandoned_and_tied_matches_share_points(scenario):
    event_id = scenario["event_id"]
    legend = [m for m in scenario["matches"] if m["group"] == "Legend" and m["stage"] == "group"]
    abandoned, tied = legend[0], legend[1]

    match = _run(
        server.abandon_match(
            event_id, abandoned["id"], MatchAbandonRequest(reason="Rain"), USER
        )
    )
    assert match["status"] == "abandoned"
    assert match["result"]["outcome"] == "abandoned"
    assert match["result"]["points"] == {"team_a": 1, "team_b": 1}

    match = _run(
        server.record_match_result(
            event_id,
            tied["id"],
            MatchResultRequest(
                innings=[
                    InningsInput(team=tied["team_a"], runs=100, wickets=8, overs=12),
                    InningsInput(team=tied["team_b"], runs=100, wickets=9, overs=12),
                ]
            ),
            USER,
        )
    )
    assert match["result"]["outcome"] == "tie"
    assert match["result"]["winner"] is None
    assert match["result"]["points"] == {"team_a": 1, "team_b": 1}

    table = _run(server.get_points_table(event_id, USER))
    legend_rows = {
        r["team"]: r
        for g in table["groups"] if g["group"] == "Legend"
        for r in g["rows"]
    }
    for team in (abandoned["team_a"], abandoned["team_b"]):
        assert legend_rows[team]["no_result"] == 1
        assert legend_rows[team]["points"] >= 1
    for team in (tied["team_a"], tied["team_b"]):
        assert legend_rows[team]["tied"] == 1


def test_public_tournament_page_without_auth(scenario):
    event_id = scenario["event_id"]
    match = _match(scenario, 1)
    # Minimal result so performers/table have something to aggregate.
    _run(
        server.set_match_playing_xi(
            event_id,
            match["id"],
            PlayingXIRequest(
                side="team_a",
                players=[PlayingXIPlayer(name="Star Batter")],
                locked=True,
                locked_by="Captain A",
            ),
            USER,
        )
    )
    _run(
        server.record_match_result(
            event_id,
            match["id"],
            MatchResultRequest(
                innings=[
                    InningsInput(team=match["team_a"], runs=150, wickets=6, overs=12),
                    InningsInput(team=match["team_b"], runs=130, wickets=9, overs=12),
                ],
                man_of_match="Star Batter",
                top_batter=TopBatterInput(name="Star Batter", runs=74),
                top_bowler=TopBowlerInput(name="Star Bowler", wickets=4),
            ),
            USER,
        )
    )

    page = _run(server.get_public_tournament(event_id))  # no user at all
    assert page["event"] == {"id": event_id, "name": "KGRA Test Tournament"}
    assert len(page["matches"]) == 14
    assert {g["group"] for g in page["points_table"]["groups"]} == {"Pro", "Legend"}
    performers = page["top_performers"]
    assert performers["batters"][0] == {
        "name": "Star Batter",
        "team": match["team_a"],
        "runs": 74,
    }
    assert performers["bowlers"][0]["wickets"] == 4
    assert performers["man_of_match"][0]["count"] == 1
    # Finals never appear in the league table.
    table_teams = {
        r["team"] for g in page["points_table"]["groups"] for r in g["rows"]
    }
    assert "Winner of Pro" not in table_teams


def test_notifications_are_prepared_gated_templates_only(scenario):
    event_id = scenario["event_id"]
    notifications = _run(server.list_tournament_notifications(event_id, USER))[
        "notifications"
    ]
    # Captain + official reminders for each of the 14 fixtures.
    assert len(notifications) == 28
    assert all(n["status"] == "gated" for n in notifications)
    kinds = {n["kind"] for n in notifications}
    assert kinds == {"captain_report_reminder", "official_reminder"}
    captain = next(n for n in notifications if n["kind"] == "captain_report_reminder")
    assert "30 minutes before" in captain["message"]
    assert len(captain["recipients"]) == 2
    official = next(n for n in notifications if n["kind"] == "official_reminder")
    assert official["recipients"] == [
        "Umpire 1",
        "Umpire 2",
        "Scorer",
        "Commentator",
        "Live streaming operator",
        "Photographer",
    ]

    match = _match(scenario, 1)
    _run(
        server.record_match_toss(
            event_id,
            match["id"],
            TossRequest(winner=match["team_a"], decision="bowl", recorded_by="Ump One"),
            USER,
        )
    )
    _run(
        server.record_match_result(
            event_id,
            match["id"],
            MatchResultRequest(
                innings=[
                    InningsInput(team=match["team_a"], runs=90, wickets=10, overs=11),
                    InningsInput(team=match["team_b"], runs=91, wickets=2, overs=9.4),
                ]
            ),
            USER,
        )
    )
    notifications = _run(server.list_tournament_notifications(event_id, USER))[
        "notifications"
    ]
    kinds = {n["kind"] for n in notifications}
    assert {"toss_result", "result_broadcast"} <= kinds
    assert all(n["status"] == "gated" for n in notifications)


def test_checklist_template_default_and_per_event_edit(scenario):
    event_id = scenario["event_id"]
    template = _run(server.get_checklist_template(event_id, USER))["items"]
    assert len(template) == 16
    assert [i["key"] for i in template if i["section"] == "Pre-match"][-3:] == [
        "live_streaming_ready",
        "commentary_ready",
        "photographer_present",
    ]
    assert template[0] == {
        "key": "pitch_ready",
        "section": "Pre-match",
        "label": "Pitch ready",
    }

    custom = [
        {"key": "pitch_ready", "section": "Pre-match", "label": "Pitch ready"},
        {"key": "result_entered", "section": "Post-match", "label": "Result entered"},
    ]
    saved = _run(
        server.put_checklist_template(
            event_id, ChecklistTemplateRequest(items=custom), USER
        )
    )
    assert saved["items"] == custom
    assert _run(server.get_checklist_template(event_id, USER))["items"] == custom
    # Matches generated earlier keep their instantiated 16-item list.
    match = _run(
        server.get_tournament_match(event_id, scenario["matches"][0]["id"], USER)
    )
    assert len(match["checklist"]) == 16


# ---------------------------------------------------------------- pure logic

def test_overs_notation_and_result_maths():
    assert tournament.overs_to_balls(12) == 72
    assert tournament.overs_to_balls(11.3) == 69
    assert tournament.overs_to_balls("10.2") == 62
    with pytest.raises(ValueError):
        tournament.overs_to_balls(11.6)

    match = {"team_a": "A", "team_b": "B", "overs": 12}
    innings, result = tournament.compute_result(
        match,
        [
            {"team": "A", "runs": 140, "wickets": 7, "overs": 12},
            {"team": "B", "runs": 115, "wickets": 10, "overs": 11.1},
        ],
    )
    assert result["winner"] == "A"
    assert result["margin_text"] == "A won by 25 runs"
    assert result["points"] == {"team_a": 2, "team_b": 0}

    _, no_result = tournament.compute_result(match, [], outcome="no_result")
    assert no_result["points"] == {"team_a": 1, "team_b": 1}

    with pytest.raises(ValueError):
        tournament.compute_result(
            match,
            [{"team": "A", "runs": 100, "wickets": 5, "overs": 12}],
        )
    assert (tournament.POINTS_WIN, tournament.POINTS_TIE) == (2, 1)
    assert tournament.POINTS_NO_RESULT == tournament.POINTS_ABANDONED == 1
