"""
Tournament conduction logic (KGRA modules): matches generated from a
saved schedule, the per-match digital checklist, result / points /
NRR computation, top-performer aggregation and notification template
rendering.

Pure module: no database, no network, no LLM — mirroring app.schedule.
The endpoints in server.py own storage (Postgres JSONB rows or
Firestore documents, same document shape on both) and call into here
for every calculation, so the maths is unit-testable without a DB.

Points (league/group stage only; finals never count in the table):
    win = 2, tie = 1 each, no-result = 1 each, abandoned = 1 each,
    loss = 0.

NRR: (runs scored / overs faced) - (runs conceded / overs bowled),
overs in cricket notation (11.3 = 11 overs 3 balls = 69 balls). An
all-out innings (10 wickets) counts as the full overs allocation.
No-result and abandoned matches count for points but are excluded
from NRR (a washed-out partial innings must not skew the table).

Notifications are PREPARATION ONLY: this module renders template
records with status "gated". There is deliberately no sending code
anywhere — WhatsApp sending needs the organiser's explicit approval
(and the sender is at its free-plan limit until 4 Jan 2027).
"""

from __future__ import annotations

import copy
import uuid
from typing import Any, Callable, Optional

POINTS_WIN = 2
POINTS_TIE = 1
POINTS_NO_RESULT = 1
POINTS_ABANDONED = 1
POINTS_LOSS = 0

MATCH_STATUSES = ("scheduled", "toss", "live", "completed", "abandoned")

# Sane status transitions for the manual status endpoint. Result entry
# and abandon have their own endpoints and set completed/abandoned
# directly. Same-status is always allowed (idempotent).
ALLOWED_TRANSITIONS: dict[str, tuple[str, ...]] = {
    "scheduled": ("toss", "live", "abandoned"),
    "toss": ("scheduled", "live", "abandoned"),
    "live": ("completed", "abandoned"),
    "completed": (),
    "abandoned": (),
}

# The KGRA default checklist (16 items). Per-event editable via the
# checklist-template endpoints; each match instantiates its own copy
# at generation time, so later template edits never rewrite a match
# already in progress.
DEFAULT_CHECKLIST_TEMPLATE: list[dict[str, str]] = [
    {"key": "pitch_ready", "section": "Pre-match", "label": "Pitch ready"},
    {"key": "balls_stumps_bails", "section": "Pre-match", "label": "Balls, stumps and bails"},
    {"key": "boundary_markers", "section": "Pre-match", "label": "Boundary markers"},
    {"key": "toss_done", "section": "Pre-match", "label": "Toss done and recorded"},
    {"key": "playing_xis_locked", "section": "Pre-match", "label": "Both playing XIs submitted and locked"},
    {"key": "officials_present", "section": "Pre-match", "label": "Umpires and scorer present"},
    {"key": "live_streaming_ready", "section": "Pre-match", "label": "Live streaming setup ready"},
    {"key": "commentary_ready", "section": "Pre-match", "label": "Commentary ready"},
    {"key": "photographer_present", "section": "Pre-match", "label": "Photographer present"},
    {"key": "innings_times", "section": "During", "label": "Innings start/end times logged"},
    {"key": "delay_log", "section": "During", "label": "Rain/delay log"},
    {"key": "disputes_noted", "section": "During", "label": "Disputes noted"},
    {"key": "result_entered", "section": "Post-match", "label": "Result entered"},
    {"key": "scorecard_signed_off", "section": "Post-match", "label": "Scorecard signed off by both captains and umpire"},
    {"key": "man_of_match_recorded", "section": "Post-match", "label": "Man of the match recorded"},
    {"key": "equipment_returned", "section": "Post-match", "label": "Equipment returned"},
]


def default_checklist_template() -> list[dict[str, str]]:
    return copy.deepcopy(DEFAULT_CHECKLIST_TEMPLATE)


# Per-match officials the organiser can assign by name. Records made
# before commentator/streaming/photographer existed simply lack those
# keys — everywhere treats a missing key as unassigned.
OFFICIAL_ROLES: tuple[tuple[str, str], ...] = (
    ("umpire1", "Umpire 1"),
    ("umpire2", "Umpire 2"),
    ("scorer", "Scorer"),
    ("commentator", "Commentator"),
    ("streaming_operator", "Live streaming operator"),
    ("photographer", "Photographer"),
)


def empty_officials() -> dict[str, None]:
    return {key: None for key, _label in OFFICIAL_ROLES}


def normalise_checklist_template(items: Any) -> list[dict[str, str]]:
    """Validate a checklist template submitted by the organiser.

    Raises ValueError naming the problem; never returns a half-valid
    template. Keys must be unique (ticks address items by key).
    """
    if not isinstance(items, list) or not items:
        raise ValueError("Checklist template needs at least one item")
    seen: set[str] = set()
    out: list[dict[str, str]] = []
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Each checklist item must be an object")
        key = str(item.get("key") or "").strip()
        section = str(item.get("section") or "").strip()
        label = str(item.get("label") or "").strip()
        if not key or not section or not label:
            raise ValueError("Each checklist item needs a key, section and label")
        if key in seen:
            raise ValueError(f"Duplicate checklist item key '{key}'")
        seen.add(key)
        out.append({"key": key, "section": section, "label": label})
    return out


def instantiate_checklist(template: list[dict[str, str]]) -> list[dict[str, Any]]:
    """A fresh per-match checklist from a template (nothing ticked)."""
    return [
        {
            "key": item["key"],
            "section": item["section"],
            "label": item["label"],
            "done": False,
            "ticked_by": None,
            "ticked_at": None,
            "note": None,
        }
        for item in template
    ]


def remaining_checklist_items(match: dict[str, Any]) -> list[dict[str, Any]]:
    """Checklist items not yet ticked (the close gate)."""
    return [i for i in (match.get("checklist") or []) if not i.get("done")]


def checklist_complete(match: dict[str, Any]) -> bool:
    items = match.get("checklist") or []
    return bool(items) and all(i.get("done") for i in items)


def tick_checklist_item(
    match: dict[str, Any],
    item_key: str,
    ticked_by: Optional[str],
    ticked_at: str,
    note: Optional[str] = None,
) -> bool:
    """Tick one item in place, recording who/when. False if unknown key."""
    for item in match.get("checklist") or []:
        if item.get("key") == item_key:
            item["done"] = True
            item["ticked_by"] = ticked_by
            item["ticked_at"] = ticked_at
            if note is not None:
                item["note"] = note
            return True
    return False


def untick_checklist_item(match: dict[str, Any], item_key: str) -> bool:
    for item in match.get("checklist") or []:
        if item.get("key") == item_key:
            item["done"] = False
            item["ticked_by"] = None
            item["ticked_at"] = None
            item["note"] = None
            return True
    return False


# ---------------------------------------------------------------- matches

def _schedule_days(schedule_doc: Any) -> list[dict[str, Any]]:
    """Days list from a saved schedule, whichever wrapper it arrives in.

    Saved shape (both backends): {conditions, schedule: {conditions,
    days, total_matches}}. A bare generated schedule {conditions, days,
    total_matches} is also accepted.
    """
    if not isinstance(schedule_doc, dict):
        return []
    inner = schedule_doc.get("schedule")
    if isinstance(inner, dict) and isinstance(inner.get("days"), list):
        return inner["days"]
    if isinstance(schedule_doc.get("days"), list):
        return schedule_doc["days"]
    return []


def resolve_team_id(team_name: Optional[str], teams: list[dict[str, Any]]) -> Optional[str]:
    """Event team id for a schedule team name (case/space-insensitive)."""
    if not team_name:
        return None
    wanted = str(team_name).strip().lower()
    for team in teams or []:
        if str(team.get("name") or "").strip().lower() == wanted:
            return team.get("id")
    return None


def generate_matches_from_schedule(
    event_id: str,
    schedule_doc: Any,
    teams: list[dict[str, Any]],
    checklist_template: list[dict[str, str]],
    venue: Optional[str] = None,
    now: str = "",
    id_factory: Optional[Callable[[], str]] = None,
) -> list[dict[str, Any]]:
    """One match record per fixture in the saved schedule.

    Finals keep their placeholder team names ("Winner of Pro" etc.) —
    the organiser edits the real teams in once they are known; team
    ids resolve by name where a real team matches, else None.
    Raises ValueError when the schedule has no fixtures.
    """
    days = _schedule_days(schedule_doc)
    fixtures: list[dict[str, Any]] = []
    for day in days:
        if not isinstance(day, dict):
            continue
        for fixture in day.get("matches") or []:
            if isinstance(fixture, dict):
                fixtures.append((day, fixture))
    if not fixtures:
        raise ValueError("Saved schedule has no fixtures")

    make_id = id_factory or (lambda: str(uuid.uuid4()))
    matches: list[dict[str, Any]] = []
    for position, (day, fixture) in enumerate(fixtures, start=1):
        team_a = fixture.get("team_a")
        team_b = fixture.get("team_b")
        matches.append(
            {
                "id": make_id(),
                "event_id": event_id,
                "match_number": fixture.get("match") or position,
                "group": fixture.get("group"),
                "stage": fixture.get("stage") or "group",
                "day": fixture.get("day", day.get("day")),
                "date": fixture.get("date", day.get("date")),
                "start_time": fixture.get("start_time"),
                "end_time": fixture.get("end_time"),
                # A venue set on the fixture itself (organiser-edited
                # schedule) wins over the board-level default.
                "venue": fixture.get("venue") or venue,
                "team_a": team_a,
                "team_b": team_b,
                "team_a_id": resolve_team_id(team_a, teams),
                "team_b_id": resolve_team_id(team_b, teams),
                "overs": fixture.get("overs"),
                "status": "scheduled",
                "toss": None,
                "playing_xi": None,
                "officials": empty_officials(),
                "checklist": instantiate_checklist(checklist_template),
                "innings": [],
                "result": None,
                "man_of_match": None,
                "top_batter": None,
                "top_bowler": None,
                "result_photo_url": None,
                "result_photo_parsed": None,
                "closed_at": None,
                "created_at": now,
                "updated_at": now,
            }
        )
    matches.sort(key=lambda m: m["match_number"])
    return matches


def validate_status_transition(current: str, target: str) -> None:
    """Raise ValueError on an unknown status or an illegal move."""
    if target not in MATCH_STATUSES:
        raise ValueError(
            f"Unknown match status '{target}' — use one of {', '.join(MATCH_STATUSES)}"
        )
    if current == target:
        return
    if target not in ALLOWED_TRANSITIONS.get(current, ()):
        raise ValueError(f"Match cannot go from '{current}' to '{target}'")


# ---------------------------------------------------------------- results

def overs_to_balls(overs: Any) -> int:
    """Cricket overs notation to balls: 12 -> 72, 11.3 -> 69.

    The fractional digit is balls (0-5), never a decimal fraction.
    Raises ValueError on anything that is not valid notation.
    """
    if isinstance(overs, bool) or overs is None:
        raise ValueError(f"Invalid overs value '{overs}'")
    if isinstance(overs, int):
        whole, balls = overs, 0
    elif isinstance(overs, float):
        tenths = round(overs * 10)
        if abs(overs * 10 - tenths) > 1e-6:
            raise ValueError(
                f"Invalid overs value '{overs}' — use cricket notation (11.3 = 11 overs 3 balls)"
            )
        whole, balls = divmod(tenths, 10)
    elif isinstance(overs, str):
        text = overs.strip()
        if "." in text:
            whole_s, _, balls_s = text.partition(".")
            if len(balls_s) != 1 or not balls_s.isdigit() or not whole_s.isdigit():
                raise ValueError(
                    f"Invalid overs value '{overs}' — use cricket notation (11.3 = 11 overs 3 balls)"
                )
            whole, balls = int(whole_s), int(balls_s)
        elif text.isdigit():
            whole, balls = int(text), 0
        else:
            raise ValueError(f"Invalid overs value '{overs}'")
    else:
        raise ValueError(f"Invalid overs value '{overs}'")
    if whole < 0 or balls > 5:
        raise ValueError(
            f"Invalid overs value '{overs}' — the part after the dot is balls, 0 to 5"
        )
    return whole * 6 + balls


def _normalise_innings(
    match: dict[str, Any], innings: Any
) -> list[dict[str, Any]]:
    if innings is None:
        return []
    if not isinstance(innings, list):
        raise ValueError("innings must be a list")
    sides = {match.get("team_a"), match.get("team_b")}
    allocation_balls = None
    if match.get("overs"):
        allocation_balls = overs_to_balls(match["overs"])
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entry in innings:
        if not isinstance(entry, dict):
            raise ValueError("Each innings must be an object")
        team = entry.get("team")
        if team not in sides:
            raise ValueError(
                f"Innings team '{team}' is not one of this match's teams "
                f"({match.get('team_a')} / {match.get('team_b')})"
            )
        if team in seen:
            raise ValueError(f"Duplicate innings for '{team}'")
        seen.add(team)
        runs, wickets = entry.get("runs"), entry.get("wickets")
        for name, value in (("runs", runs), ("wickets", wickets)):
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise ValueError(f"Innings {name} must be a whole number, 0 or more")
        if wickets > 10:
            raise ValueError("Innings wickets cannot exceed 10")
        balls = overs_to_balls(entry.get("overs"))
        if allocation_balls is not None and balls > allocation_balls:
            raise ValueError(
                f"Innings overs {entry.get('overs')} exceed the match "
                f"allocation of {match.get('overs')} overs"
            )
        out.append(
            {
                "team": team,
                "runs": runs,
                "wickets": wickets,
                "overs": entry.get("overs"),
                "overs_balls": balls,
            }
        )
    return out


def compute_result(
    match: dict[str, Any],
    innings: Any,
    outcome: Optional[str] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Normalised innings + result {winner, margin_text, outcome, points}.

    Winner and margin are computed from the scores; `outcome` only
    needs to be supplied for a no-result (or to assert a tie). A
    supplied outcome that contradicts the scores is refused rather
    than stored. Result + scorecard summary only — no ball-by-ball.
    """
    if outcome is not None and outcome not in ("win", "tie", "no_result"):
        raise ValueError("outcome must be 'win', 'tie' or 'no_result'")
    norm = _normalise_innings(match, innings)
    team_a, team_b = match.get("team_a"), match.get("team_b")

    if outcome == "no_result":
        return norm, {
            "winner": None,
            "margin_text": "No result",
            "outcome": "no_result",
            "points": {"team_a": POINTS_NO_RESULT, "team_b": POINTS_NO_RESULT},
        }

    if len(norm) != 2:
        raise ValueError(
            "A decided result needs both innings — or set outcome to 'no_result'"
        )
    first, second = norm
    if first["runs"] == second["runs"]:
        if outcome == "win":
            raise ValueError("Scores are level — this is a tie, not a win")
        return norm, {
            "winner": None,
            "margin_text": "Match tied",
            "outcome": "tie",
            "points": {"team_a": POINTS_TIE, "team_b": POINTS_TIE},
        }
    if outcome == "tie":
        raise ValueError("Scores are not level — this is not a tie")

    if first["runs"] > second["runs"]:
        winner, margin = first["team"], first["runs"] - second["runs"]
        margin_text = f"{winner} won by {margin} run" + ("" if margin == 1 else "s")
    else:
        winner = second["team"]
        wickets_left = 10 - second["wickets"]
        margin_text = (
            f"{winner} won by {wickets_left} wicket"
            + ("" if wickets_left == 1 else "s")
        )
    return norm, {
        "winner": winner,
        "margin_text": margin_text,
        "outcome": "win",
        "points": {
            "team_a": POINTS_WIN if winner == team_a else POINTS_LOSS,
            "team_b": POINTS_WIN if winner == team_b else POINTS_LOSS,
        },
    }


def abandoned_result(reason: Optional[str] = None) -> dict[str, Any]:
    margin_text = "Match abandoned"
    if reason and str(reason).strip():
        margin_text += f" — {str(reason).strip()}"
    return {
        "winner": None,
        "margin_text": margin_text,
        "outcome": "abandoned",
        "points": {"team_a": POINTS_ABANDONED, "team_b": POINTS_ABANDONED},
    }


# ---------------------------------------------------------------- table

def _empty_row(team: str) -> dict[str, Any]:
    return {
        "team": team,
        "played": 0,
        "won": 0,
        "lost": 0,
        "tied": 0,
        "no_result": 0,
        "points": 0,
        "nrr": 0.0,
        "_runs_for": 0,
        "_balls_faced": 0,
        "_runs_against": 0,
        "_balls_bowled": 0,
    }


def compute_points_table(matches: list[dict[str, Any]]) -> dict[str, Any]:
    """League table per group. Finals do not count.

    Every group-stage team appears from the start (played 0), so the
    public page shows the full table before a ball is bowled.
    """
    groups: dict[str, dict[str, dict[str, Any]]] = {}
    order: list[str] = []
    for match in sorted(matches or [], key=lambda m: m.get("match_number") or 0):
        if match.get("stage") == "final":
            continue
        group = match.get("group") or ""
        if group not in groups:
            groups[group] = {}
            order.append(group)
        rows = groups[group]
        for side in ("team_a", "team_b"):
            team = match.get(side)
            if team and team not in rows:
                rows[team] = _empty_row(team)

        result = match.get("result")
        if match.get("status") not in ("completed", "abandoned") or not result:
            continue
        team_a, team_b = match.get("team_a"), match.get("team_b")
        if team_a not in rows or team_b not in rows:
            continue
        outcome = result.get("outcome")
        points = result.get("points") or {}
        for team, key in ((team_a, "team_a"), (team_b, "team_b")):
            rows[team]["played"] += 1
            rows[team]["points"] += points.get(key) or 0
        if outcome == "win":
            winner = result.get("winner")
            loser = team_b if winner == team_a else team_a
            if winner in rows:
                rows[winner]["won"] += 1
                rows[loser]["lost"] += 1
        elif outcome == "tie":
            rows[team_a]["tied"] += 1
            rows[team_b]["tied"] += 1
        elif outcome in ("no_result", "abandoned"):
            rows[team_a]["no_result"] += 1
            rows[team_b]["no_result"] += 1

        # NRR: decided matches (win/tie) only. An all-out innings is
        # charged the full allocation, for both sides of the ledger.
        if outcome in ("win", "tie"):
            allocation = overs_to_balls(match["overs"]) if match.get("overs") else None
            for inn in match.get("innings") or []:
                batting = inn.get("team")
                bowling = team_b if batting == team_a else team_a
                if batting not in rows:
                    continue
                balls = inn.get("overs_balls")
                if balls is None:
                    balls = overs_to_balls(inn.get("overs"))
                if (inn.get("wickets") or 0) >= 10 and allocation is not None:
                    balls = allocation
                rows[batting]["_runs_for"] += inn.get("runs") or 0
                rows[batting]["_balls_faced"] += balls
                rows[bowling]["_runs_against"] += inn.get("runs") or 0
                rows[bowling]["_balls_bowled"] += balls

    out_groups = []
    for group in order:
        rows = list(groups[group].values())
        for row in rows:
            scored = (
                row["_runs_for"] / (row["_balls_faced"] / 6)
                if row["_balls_faced"]
                else 0.0
            )
            conceded = (
                row["_runs_against"] / (row["_balls_bowled"] / 6)
                if row["_balls_bowled"]
                else 0.0
            )
            row["nrr"] = round(scored - conceded, 3)
            for key in ("_runs_for", "_balls_faced", "_runs_against", "_balls_bowled"):
                del row[key]
        rows.sort(key=lambda r: (-r["points"], -r["nrr"], -r["won"], r["team"]))
        out_groups.append({"group": group, "rows": rows})
    return {"groups": out_groups}


def _player_team(match: dict[str, Any], player_name: Optional[str]) -> Optional[str]:
    """Team a named player belongs to, from the locked playing XIs."""
    if not player_name:
        return None
    xi = match.get("playing_xi") or {}
    for side in ("team_a", "team_b"):
        for player in (xi.get(side) or {}).get("players") or []:
            if str(player.get("name") or "").strip().lower() == str(player_name).strip().lower():
                return match.get(side)
    return None


def compute_top_performers(
    matches: list[dict[str, Any]], limit: int = 5
) -> dict[str, Any]:
    """Aggregate the per-match summary performers across the event.

    Only the entered summaries exist (top batter / top bowler / man of
    the match per match), so totals are sums of those. A player's team
    is resolved from the playing XIs where possible, else None.
    """
    batters: dict[tuple, dict[str, Any]] = {}
    bowlers: dict[tuple, dict[str, Any]] = {}
    moms: dict[tuple, dict[str, Any]] = {}
    for match in matches or []:
        if match.get("status") not in ("completed", "abandoned"):
            continue
        top_batter = match.get("top_batter") or {}
        if top_batter.get("name"):
            team = _player_team(match, top_batter["name"])
            entry = batters.setdefault(
                (top_batter["name"], team),
                {"name": top_batter["name"], "team": team, "runs": 0},
            )
            entry["runs"] += top_batter.get("runs") or 0
        top_bowler = match.get("top_bowler") or {}
        if top_bowler.get("name"):
            team = _player_team(match, top_bowler["name"])
            entry = bowlers.setdefault(
                (top_bowler["name"], team),
                {"name": top_bowler["name"], "team": team, "wickets": 0},
            )
            entry["wickets"] += top_bowler.get("wickets") or 0
        mom = match.get("man_of_match")
        if mom:
            team = _player_team(match, mom)
            entry = moms.setdefault(
                (mom, team), {"name": mom, "team": team, "count": 0}
            )
            entry["count"] += 1

    def top(entries: dict, key: str) -> list[dict[str, Any]]:
        return sorted(
            entries.values(), key=lambda e: (-e[key], e["name"])
        )[:limit]

    return {
        "batters": top(batters, "runs"),
        "bowlers": top(bowlers, "wickets"),
        "man_of_match": top(moms, "count"),
    }


# ---------------------------------------------------------------- notifications
# PREPARATION ONLY. These records are templates for the organiser to
# review; status is always "gated" and nothing in this codebase sends
# them. Sending needs the user's explicit approval immediately before
# the action (standing rule), and the WhatsApp sender is at its
# free-plan limit until 4 Jan 2027.

def _when_text(match: dict[str, Any]) -> str:
    parts = []
    if match.get("date"):
        parts.append(str(match["date"]))
    if match.get("start_time"):
        parts.append(f"at {match['start_time']}")
    if match.get("venue"):
        parts.append(f"at {match['venue']}")
    return " ".join(parts) if parts else "as scheduled"


def _notification(
    match: dict[str, Any],
    kind: str,
    recipients: list[str],
    message: str,
    now: str,
) -> dict[str, Any]:
    # Deterministic id: re-recording a toss/result updates the one
    # template instead of piling up duplicates.
    notif_id = str(
        uuid.uuid5(
            uuid.NAMESPACE_URL,
            f"powerauction:{match.get('event_id')}:{match.get('id')}:{kind}",
        )
    )
    return {
        "id": notif_id,
        "kind": kind,
        "match_id": match.get("id"),
        "match_number": match.get("match_number"),
        "recipients": recipients,
        "message": message,
        "status": "gated",
        "created_at": now,
    }


def _fixture_text(match: dict[str, Any]) -> str:
    return (
        f"Match {match.get('match_number')}: {match.get('team_a')} vs "
        f"{match.get('team_b')} ({match.get('group')}), {_when_text(match)}"
    )


def official_reminder_notification(
    match: dict[str, Any], now: str
) -> dict[str, Any]:
    """Prepared reminder for every assigned official role.

    Unassigned roles keep their role label as the recipient, so the
    organiser sees who is still to be named. Deterministic id: when
    officials are (re)assigned the one template is updated in place.
    """
    officials = match.get("officials") or {}
    recipients = [
        officials.get(key) or label for key, label in OFFICIAL_ROLES
    ]
    return _notification(
        match,
        "official_reminder",
        recipients,
        f"Reminder: you are officiating {_fixture_text(match)}. Please report "
        "30 minutes before the start.",
        now,
    )


def match_generated_notifications(
    match: dict[str, Any], now: str
) -> list[dict[str, Any]]:
    """Captain report reminders + official reminders for one fixture."""
    return [
        _notification(
            match,
            "captain_report_reminder",
            [f"{match.get('team_a')} captain", f"{match.get('team_b')} captain"],
            f"Reminder: {_fixture_text(match)}. Captains, please report to the ground "
            "30 minutes before the start with your playing XI.",
            now,
        ),
        official_reminder_notification(match, now),
    ]


def toss_notification(match: dict[str, Any], now: str) -> dict[str, Any]:
    toss = match.get("toss") or {}
    decision = "bat" if toss.get("decision") == "bat" else "bowl"
    return _notification(
        match,
        "toss_result",
        [f"{match.get('team_a')} captain", f"{match.get('team_b')} captain"],
        f"Match {match.get('match_number')} toss: {toss.get('winner')} won "
        f"the toss and chose to {decision} first. "
        f"{match.get('team_a')} vs {match.get('team_b')}, {_when_text(match)}.",
        now,
    )


def result_notification(match: dict[str, Any], now: str) -> dict[str, Any]:
    result = match.get("result") or {}
    scores = "; ".join(
        f"{inn.get('team')} {inn.get('runs')}/{inn.get('wickets')} "
        f"({inn.get('overs')} ov)"
        for inn in match.get("innings") or []
    )
    message = f"Match {match.get('match_number')} result: {result.get('margin_text')}."
    if scores:
        message += f" {scores}."
    if match.get("man_of_match"):
        message += f" Man of the match: {match['man_of_match']}."
    return _notification(
        match,
        "result_broadcast",
        [f"{match.get('team_a')} captain", f"{match.get('team_b')} captain"],
        message,
        now,
    )
