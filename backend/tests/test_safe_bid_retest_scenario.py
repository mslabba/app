"""
Full re-test: the user's 10 Dec scenario, end to end through the API.

Builds a FRESH test event through the backend's own create handlers
(create event, categories, teams, players, sales — no live KGRA data
is touched) and verifies the safe-bid / category rules against it:

- 4 teams, 52 players, 4 categories (Icon min 1 / max 1, A min 4 / max 6,
  B min 4 / max 6, C min 2 / max 3), each team on a ₹2,50,000 purse.
- Alpha: spent ₹1,00,000 (1 Icon + 2 A + 1 B), remaining ₹1,50,000 —
  the user's example team.
- Beta: nothing bought yet.
- Gamma: every minimum met (1 Icon, 4 A, 4 B, 2 C), spent ₹1,80,000.
- Delta: spent ₹2,35,000 on 5 players, minimums almost all unfilled —
  and holding 3 C players, i.e. at C's configured max of 3.

Checks:
(a) a team holding its 1 Icon gets the category-max warning on a
    second Icon sale attempt (``category_limit.at_max``);
(b) safe bid = remaining minus the base-price reserve for unfilled
    minimum slots, with the category adjustment crediting the slot
    the purchase would fill;
(c) the summary Live control renders per team carries the adjusted
    safe bid, the category list and per-team category counts;
(d) the 10 Dec misfire cannot recur: a team with no unfilled
    minimums has safe bid == remaining, and a team whose obligations
    exceed remaining shows safe bid 0 with a correct breakdown.
Also asserts the backend can see the test event's own data first
(teams / categories / players list endpoints return what was created)
— the live KGRA event's invisibility to the Railway backend is a
separate, still-open data question (see the PR description).

Run: cd backend && export PYTHONPATH=. && pytest tests/test_safe_bid_retest_scenario.py -v
"""

from __future__ import annotations

import asyncio
import os
import sys
import threading
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from google.api_core import exceptions as api_exceptions

import server
from models import CategoryCreate, EventCreate, EventRules, PlayerCreate, TeamCreate


# ---------------------------------------------------------------- fake Firestore
# Same shape as tests/test_serial_numbers_firestore.py (whose fake
# transaction emulates Firestore's serializable transactions), plus
# chained ``where`` (the sale paths filter twice) and ``limit``.

class _Doc:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = dict(data)
        self.exists = True

    def to_dict(self):
        return dict(self._data)


class _MissingDoc:
    exists = False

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
        if data is None:
            return _MissingDoc()
        return _Doc(self._doc_id, data)

    def update(self, fields):
        with self._collection._db._lock:
            self._collection._docs[self._doc_id].update(fields)
            self._collection._bump(self._doc_id)

    def set(self, data):
        with self._collection._db._lock:
            self._collection._docs[self._doc_id] = dict(data)
            self._collection._bump(self._doc_id)


class _Collection:
    def __init__(self, db, name, docs):
        self._db = db
        self._name = name
        self._docs = {d["id"]: dict(d) for d in docs}
        self._versions = {doc_id: 0 for doc_id in self._docs}

    def _bump(self, doc_id):
        self._versions[doc_id] = self._versions.get(doc_id, 0) + 1

    def where(self, field, _op, value):
        return _Query(
            [
                _Doc(doc_id, data)
                for doc_id, data in self._docs.items()
                if data.get(field) == value
            ]
        )

    def document(self, doc_id):
        return _DocRef(self, doc_id)

    def stream(self):
        return iter(_Doc(doc_id, data) for doc_id, data in self._docs.items())


class _FakeTransaction:
    _read_only = False
    _max_attempts = 5

    def __init__(self, db):
        self._db = db
        self._id = None
        self._read_versions: dict = {}
        self._writes: dict = {}

    def _clean_up(self):
        self._read_versions = {}
        self._writes = {}

    def _begin(self, retry_id=None):
        self._id = retry_id or f"txn-{uuid.uuid4().hex[:8]}"
        self._read_versions = {}
        self._writes = {}

    def get(self, ref):
        with self._db._lock:
            data = ref._collection._docs.get(ref._doc_id)
            self._read_versions[(ref._collection._name, ref._doc_id)] = (
                ref._collection._versions.get(ref._doc_id, 0)
            )
        if data is None:
            return iter([])
        return iter([_Doc(ref._doc_id, data)])

    def set(self, ref, data, merge=False):
        self._writes[(ref._collection._name, ref._doc_id)] = (ref, data, merge)

    def update(self, ref, fields):
        current = self._writes.get((ref._collection._name, ref._doc_id))
        base = dict(current[1]) if current else {}
        base.update(fields)
        self._writes[(ref._collection._name, ref._doc_id)] = (ref, base, True)

    def _commit(self):
        with self._db._lock:
            for (name, doc_id), version in self._read_versions.items():
                current = self._db._collections[name]._versions.get(doc_id, 0)
                if current != version:
                    raise api_exceptions.Aborted("fake transaction conflict")
            for (name, doc_id), (ref, data, merge) in self._writes.items():
                coll = self._db._collections[name]
                if merge:
                    coll._docs.setdefault(doc_id, {}).update(data)
                else:
                    coll._docs[doc_id] = dict(data)
                coll._bump(doc_id)


class _FakeFirestore:
    def __init__(self, collections):
        self._lock = threading.RLock()
        self._collections = {
            name: _Collection(self, name, docs)
            for name, docs in collections.items()
        }

    def collection(self, name):
        return self._collections.setdefault(name, _Collection(self, name, []))

    def transaction(self):
        return _FakeTransaction(self)


# ---------------------------------------------------------------- scenario build

USER = {"uid": "org-1", "role": "super_admin"}

CATEGORIES = [
    # name, min, max, base price
    ("Icon", 1, 1, 50000),
    ("A", 4, 6, 20000),
    ("B", 4, 6, 10000),
    ("C", 2, 3, 5000),
]

# team -> [(category name, sold price), ...]
SALES = {
    "Alpha": [("Icon", 50000), ("A", 20000), ("A", 20000), ("B", 10000)],
    "Beta": [],
    "Gamma": [("Icon", 50000)] + [("A", 20000)] * 4 + [("B", 10000)] * 4 + [("C", 5000)] * 2,
    "Delta": [("A", 120000), ("B", 100000), ("C", 5000), ("C", 5000), ("C", 5000)],
}


def _run(coro):
    return asyncio.run(coro)


def _build_scenario(db):
    """Build the 4-team / 52-player event through the create handlers."""
    event = _run(
        server.create_auction(
            EventCreate(name="Safe-bid re-test", date="2026-12-11", rules=EventRules()),
            USER,
        )
    )
    event_id = event.id
    cat_ids = {}
    for name, min_p, max_p, base in CATEGORIES:
        cat = _run(
            server.create_category(
                CategoryCreate(
                    name=name, event_id=event_id, min_players=min_p,
                    max_players=max_p, color="#888888", base_price=base,
                ),
                USER,
            )
        )
        cat_ids[name] = cat.id
    team_ids = {}
    for name in ("Alpha", "Beta", "Gamma", "Delta"):
        team = _run(
            server.create_team(
                TeamCreate(name=name, event_id=event_id, budget=250000, max_squad_size=13),
                USER,
            )
        )
        team_ids[name] = team.id
    # 13 players per category = 52 players.
    players_by_cat = {name: [] for name, _, _, _ in CATEGORIES}
    for name, _, _, base in CATEGORIES:
        for i in range(1, 14):
            player = _run(
                server.create_player(
                    PlayerCreate(name=f"{name}-{i:02d}", category_id=cat_ids[name], base_price=base),
                    USER,
                )
            )
            players_by_cat[name].append(player.id)
    # Sell the scenario squads (in category order, first N of each).
    sold_counts = {name: 0 for name, _, _, _ in CATEGORIES}
    for team_name, sales in SALES.items():
        for cat_name, price in sales:
            idx = sold_counts[cat_name]
            sold_counts[cat_name] += 1
            _run(
                server.sell_player_directly(
                    players_by_cat[cat_name][idx], team_ids[team_name],
                    price, event_id, USER,
                )
            )
    return {"db": db, "event_id": event_id, "cat_ids": cat_ids, "team_ids": team_ids}


@pytest.fixture(scope="module")
def scenario():
    # Module scope + monkeypatch do not mix (monkeypatch is function
    # scoped), so patch the server module attributes by hand and
    # restore them afterwards.
    db = _FakeFirestore(
        {"users": [{"id": "org-1", "uid": "org-1", "role": "super_admin"}]}
    )
    old_db, old_use_pg, old_pg = server.db, server._USE_POSTGRES, server._pg
    server.db, server._USE_POSTGRES, server._pg = db, False, None
    try:
        yield _build_scenario(db)
    finally:
        server.db, server._USE_POSTGRES, server._pg = old_db, old_use_pg, old_pg


# ---------------------------------------------------------------- visibility first

def test_backend_sees_the_fresh_test_event(scenario):
    event_id = scenario["event_id"]
    teams = _run(server.get_event_teams(event_id))
    assert len(teams) == 4
    assert {t.name for t in teams} == {"Alpha", "Beta", "Gamma", "Delta"}
    cats = _run(server.get_event_categories(event_id))
    assert len(cats) == 4
    players = _run(server.get_auction_players(event_id))
    assert len(players) == 52


# ---------------------------------------------------------------- (a) category-max warning

def test_alpha_at_icon_max_gets_the_warning(scenario):
    res = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Alpha"], scenario["event_id"], "Icon"
        )
    )
    limit = res["category_limit"]
    assert limit["at_max"] is True
    assert limit["category_name"] == "Icon"
    assert (limit["min_players"], limit["max_players"]) == (1, 1)
    assert limit["current_count"] == 1
    assert limit["remaining_slots"] == 0
    # No slot filled by this purchase: safe bid is the plain figure.
    assert res["max_safe_bid"] == 70000


# ---------------------------------------------------------------- (b) safe-bid figures

def test_alpha_safe_bid_matches_the_user_example(scenario):
    # Purse 250k, spent 100k, remaining 150k; still needs 2 A (40k) +
    # 3 B (30k) + 2 C (10k) = 80k reserve -> safe bid 70k.
    res = _run(
        server.get_max_safe_bid_amount(scenario["team_ids"]["Alpha"], scenario["event_id"])
    )
    assert res["remaining_budget"] == 150000
    assert res["base_price_obligations"] == 80000
    assert res["max_safe_bid"] == 70000


def test_alpha_safe_bid_for_an_a_player_credits_the_filled_slot(scenario):
    # Buying an A player fills one of the 2 still-needed A slots:
    # reserve 80k - 20k = 60k -> safe bid 90k.
    res = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Alpha"], scenario["event_id"], "A"
        )
    )
    assert res["base_price_obligations"] == 60000
    assert res["max_safe_bid"] == 90000


def test_beta_safe_bid_from_a_clean_slate(scenario):
    # Nothing bought: reserve Icon 50k + A 80k + B 40k + C 10k = 180k.
    res = _run(
        server.get_max_safe_bid_amount(scenario["team_ids"]["Beta"], scenario["event_id"])
    )
    assert res["remaining_budget"] == 250000
    assert res["base_price_obligations"] == 180000
    assert res["max_safe_bid"] == 70000
    res_a = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Beta"], scenario["event_id"], "A"
        )
    )
    assert res_a["max_safe_bid"] == 90000


# ---------------------------------------------------------------- (c) summary for Live control

def test_summary_gives_live_control_every_teams_adjusted_safe_bid(scenario):
    res = _run(
        server.get_all_teams_safe_bid_summary(scenario["event_id"], "A")
    )
    assert res["total_teams"] == 4
    assert len(res["categories"]) == 4
    by_id = {t["team_id"]: t for t in res["teams"]}
    assert by_id[scenario["team_ids"]["Alpha"]]["max_safe_bid"] == 90000
    assert by_id[scenario["team_ids"]["Beta"]]["max_safe_bid"] == 90000
    assert by_id[scenario["team_ids"]["Gamma"]]["max_safe_bid"] == 70000
    assert by_id[scenario["team_ids"]["Delta"]]["max_safe_bid"] == 0
    alpha = by_id[scenario["team_ids"]["Alpha"]]
    icon_id = scenario["cat_ids"]["Icon"]
    assert alpha["category_counts"][icon_id] == 1
    assert alpha["category_counts"][scenario["cat_ids"]["A"]] == 2


# ---------------------------------------------------------------- (d) misfire guards

def test_gamma_safe_bid_equals_remaining_when_minimums_are_met(scenario):
    res = _run(
        server.get_max_safe_bid_amount(scenario["team_ids"]["Gamma"], scenario["event_id"])
    )
    assert res["base_price_obligations"] == 0
    assert res["max_safe_bid"] == 70000
    assert res["max_safe_bid"] == res["remaining_budget"]


def test_delta_safe_bid_zero_with_correct_obligations_breakdown(scenario):
    # Remaining 15k; obligations Icon 50k + A 60k + B 30k + C 0 (Delta
    # holds 3 C, so C's minimum is met) = 140k.
    res = _run(
        server.get_max_safe_bid_amount(scenario["team_ids"]["Delta"], scenario["event_id"])
    )
    assert res["max_safe_bid"] == 0
    assert res["base_price_obligations"] == 140000
    by_cat = res["category_obligations"]
    assert by_cat[scenario["cat_ids"]["Icon"]]["remaining_obligation"] == 50000
    assert by_cat[scenario["cat_ids"]["A"]]["remaining_obligation"] == 60000
    assert by_cat[scenario["cat_ids"]["B"]]["remaining_obligation"] == 30000
    assert by_cat[scenario["cat_ids"]["C"]]["remaining_obligation"] == 0


def test_max_warning_reads_each_category_configured_max(scenario):
    # Nothing about the maxima is hardcoded: the warning reads the
    # category's own configured max_players. Icon caps at 1 (Alpha
    # holding 1 is at max) and C caps at 3 (Delta holding 3 is at
    # max, while Gamma holding 2 is not).
    alpha_icon = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Alpha"], scenario["event_id"], "Icon"
        )
    )["category_limit"]
    assert (alpha_icon["max_players"], alpha_icon["current_count"]) == (1, 1)
    assert alpha_icon["at_max"] is True
    delta_c = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Delta"], scenario["event_id"], "C"
        )
    )["category_limit"]
    assert (delta_c["max_players"], delta_c["current_count"]) == (3, 3)
    assert delta_c["at_max"] is True
    gamma_c = _run(
        server.get_max_safe_bid_amount(
            scenario["team_ids"]["Gamma"], scenario["event_id"], "C"
        )
    )["category_limit"]
    assert (gamma_c["max_players"], gamma_c["current_count"]) == (3, 2)
    assert gamma_c["at_max"] is False
    assert gamma_c["remaining_slots"] == 1
