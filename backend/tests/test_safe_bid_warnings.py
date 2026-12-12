"""
Safe-bid warnings: category-max + safe-bid figures (user rules, 10 Dec 2026).

Drives server.py's max-safe-bid endpoint and the teams safe-bid summary
against an in-memory fake Firestore — no live Firestore, no credentials.
The fake is the same shape as tests/test_serial_numbers_firestore.py,
plus chained ``where`` (the sale paths filter twice) and ``limit``.

Rules under test (warnings, never blocks):
- Rule 1: a team already at a category's max (e.g. Icon min 1 / max 1,
  team holds 1) reports ``category_limit.at_max`` for that category.
- Rule 2: safe bid = remaining purse minus the reserve for unfilled
  minimum slots (base price x slots still needed). Buying a player
  that fills a still-needed minimum slot in the on-block player's
  category drops one base price off the reserve — the old code looked
  the category NAME up in obligations keyed by category ID, so the
  adjustment never applied (fixed here).
- Misfire guards: no unfilled minimums -> safe bid == remaining;
  obligations above remaining -> safe bid 0 with a per-category
  breakdown.

Run: cd backend && export PYTHONPATH=. && pytest tests/test_safe_bid_warnings.py -v
"""

from __future__ import annotations

import asyncio
import os
import sys
import threading
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

import server


# ---------------------------------------------------------------- fake Firestore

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

    def set(self, data):
        with self._collection._db._lock:
            self._collection._docs[self._doc_id] = dict(data)


class _Collection:
    def __init__(self, db, name, docs):
        self._db = db
        self._name = name
        self._docs = {d["id"]: dict(d) for d in docs}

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


class _FakeFirestore:
    def __init__(self, collections):
        self._lock = threading.RLock()
        self._collections = {
            name: _Collection(self, name, docs)
            for name, docs in collections.items()
        }

    def collection(self, name):
        return self._collections.setdefault(name, _Collection(self, name, []))


# ---------------------------------------------------------------- fixture data

ICON = {"id": "cat-icon", "event_id": "ev1", "name": "Icon", "min_players": 1, "max_players": 1, "color": "#e11d2e", "base_price": 50000}
CAT_A = {"id": "cat-a", "event_id": "ev1", "name": "A", "min_players": 4, "max_players": 6, "color": "#2563eb", "base_price": 20000}
CAT_B = {"id": "cat-b", "event_id": "ev1", "name": "B", "min_players": 4, "max_players": 6, "color": "#16a34a", "base_price": 10000}
CAT_C = {"id": "cat-c", "event_id": "ev1", "name": "C", "min_players": 2, "max_players": 3, "color": "#d97706", "base_price": 5000}


def _sold(player_id, team_id, category_id, price):
    return {
        "id": player_id,
        "event_id": "ev1",
        "name": player_id,
        "category_id": category_id,
        "base_price": price,
        "status": "sold",
        "sold_to_team_id": team_id,
        "sold_price": price,
    }


@pytest.fixture()
def fake_db(monkeypatch):
    db = _FakeFirestore(
        {
            "users": [
                {"id": "org-1", "uid": "org-1", "role": "super_admin"},
            ],
            "events": [
                {"id": "ev1", "name": "Test Cup", "serial_starting_number": 1},
            ],
            "categories": [dict(ICON), dict(CAT_A), dict(CAT_B), dict(CAT_C)],
            "teams": [
                # Alpha: purse 250k, spent 100k (1 Icon + 2 A + 1 B), remaining 150k.
                {"id": "t-alpha", "event_id": "ev1", "name": "Alpha", "budget": 250000, "spent": 100000, "remaining": 150000, "max_squad_size": 13, "players_count": 4},
                # Gamma: minimums all met (1 Icon, 4 A, 4 B, 2 C), spent 180k.
                {"id": "t-gamma", "event_id": "ev1", "name": "Gamma", "budget": 250000, "spent": 180000, "remaining": 70000, "max_squad_size": 13, "players_count": 11},
                # Delta: spent 220k on 2 players, minimums almost all unfilled.
                {"id": "t-delta", "event_id": "ev1", "name": "Delta", "budget": 250000, "spent": 220000, "remaining": 30000, "max_squad_size": 13, "players_count": 2},
            ],
            "players": [
                _sold("p-alpha-icon", "t-alpha", "cat-icon", 50000),
                _sold("p-alpha-a1", "t-alpha", "cat-a", 20000),
                _sold("p-alpha-a2", "t-alpha", "cat-a", 20000),
                _sold("p-alpha-b1", "t-alpha", "cat-b", 10000),
                _sold("p-gamma-icon", "t-gamma", "cat-icon", 50000),
                _sold("p-gamma-a1", "t-gamma", "cat-a", 20000),
                _sold("p-gamma-a2", "t-gamma", "cat-a", 20000),
                _sold("p-gamma-a3", "t-gamma", "cat-a", 20000),
                _sold("p-gamma-a4", "t-gamma", "cat-a", 20000),
                _sold("p-gamma-b1", "t-gamma", "cat-b", 10000),
                _sold("p-gamma-b2", "t-gamma", "cat-b", 10000),
                _sold("p-gamma-b3", "t-gamma", "cat-b", 10000),
                _sold("p-gamma-b4", "t-gamma", "cat-b", 10000),
                _sold("p-gamma-c1", "t-gamma", "cat-c", 5000),
                _sold("p-gamma-c2", "t-gamma", "cat-c", 5000),
                _sold("p-delta-a1", "t-delta", "cat-a", 120000),
                _sold("p-delta-b1", "t-delta", "cat-b", 100000),
            ],
        }
    )
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "_USE_POSTGRES", False)
    monkeypatch.setattr(server, "_pg", None)
    return db


def _safe_bid(team_id, category=None):
    return asyncio.run(server.get_max_safe_bid_amount(team_id, "ev1", category))


def _summary(category=None):
    return asyncio.run(server.get_all_teams_safe_bid_summary("ev1", category))


# ---------------------------------------------------------------- Rule 2 figures

def test_safe_bid_is_remaining_minus_unfilled_minimum_reserve(fake_db):
    # Alpha: remaining 150k; still needs 2 A (40k) + 3 B (30k) + 2 C (10k)
    # = 80k reserve -> safe bid 70k.
    res = _safe_bid("t-alpha")
    assert res["remaining_budget"] == 150000
    assert res["base_price_obligations"] == 80000
    assert res["max_safe_bid"] == 70000


def test_category_adjustment_credits_the_slot_this_purchase_fills(fake_db):
    # Buying an A player fills one of Alpha's 2 still-needed A slots:
    # reserve drops one A base price (20k) -> 60k, safe bid 90k.
    # (Before the fix the name-vs-id lookup never matched, so the
    # adjustment never applied and this stayed 70k.)
    res = _safe_bid("t-alpha", "A")
    assert res["base_price_obligations"] == 60000
    assert res["max_safe_bid"] == 90000


def test_category_adjustment_accepts_category_id_too(fake_db):
    res = _safe_bid("t-alpha", "cat-a")
    assert res["base_price_obligations"] == 60000
    assert res["max_safe_bid"] == 90000


def test_no_adjustment_when_the_category_minimum_is_already_met(fake_db):
    # Alpha already holds its 1 Icon; buying another Icon fills no
    # needed slot, so the reserve stays 80k and safe bid stays 70k.
    res = _safe_bid("t-alpha", "Icon")
    assert res["base_price_obligations"] == 80000
    assert res["max_safe_bid"] == 70000


def test_unknown_category_means_no_adjustment_and_no_limit(fake_db):
    res = _safe_bid("t-alpha", "NoSuchCategory")
    assert res["base_price_obligations"] == 80000
    assert res["max_safe_bid"] == 70000
    assert res["category_limit"] is None


# ---------------------------------------------------------------- Rule 1: category max

def test_category_limit_flags_team_already_at_max(fake_db):
    res = _safe_bid("t-alpha", "Icon")
    limit = res["category_limit"]
    assert limit["category_id"] == "cat-icon"
    assert limit["category_name"] == "Icon"
    assert limit["min_players"] == 1
    assert limit["max_players"] == 1
    assert limit["current_count"] == 1
    assert limit["remaining_slots"] == 0
    assert limit["at_max"] is True


def test_category_limit_not_at_max_below_the_cap(fake_db):
    res = _safe_bid("t-alpha", "A")
    limit = res["category_limit"]
    assert limit["current_count"] == 2
    assert limit["max_players"] == 6
    assert limit["remaining_slots"] == 4
    assert limit["at_max"] is False


def test_category_limit_reads_configured_min_and_max():
    # Pure helper check, no database: the warning reads the category's
    # own configured max_players (and the reserve its min_players) —
    # nothing is hardcoded to 1. Icon caps at 1, C caps at 3.
    from models import Category

    cats = [
        Category(id="cat-icon", name="Icon", event_id="ev1", min_players=1, max_players=1, color="#e11d2e", base_price=50000),
        Category(id="cat-c", name="C", event_id="ev1", min_players=2, max_players=3, color="#d97706", base_price=5000),
    ]
    assert server._category_limit_status(cats, {"cat-icon": 1, "cat-c": 3}, "Icon")["at_max"] is True
    assert server._category_limit_status(cats, {"cat-icon": 1, "cat-c": 3}, "C")["at_max"] is True
    assert server._category_limit_status(cats, {"cat-icon": 0, "cat-c": 2}, "C")["remaining_slots"] == 1
    assert server._category_limit_status(cats, {"cat-icon": 0, "cat-c": 2}, "Icon")["at_max"] is False


# ---------------------------------------------------------------- Misfire guards (10 Dec)

def test_no_unfilled_minimums_safe_bid_equals_remaining(fake_db):
    # Gamma met every minimum: obligations 0, safe bid == remaining.
    res = _safe_bid("t-gamma")
    assert res["base_price_obligations"] == 0
    assert res["max_safe_bid"] == 70000
    assert res["max_safe_bid"] == res["remaining_budget"]


def test_obligations_above_remaining_safe_bid_zero_with_breakdown(fake_db):
    # Delta: remaining 30k, obligations Icon 50k + A 60k + B 30k + C 10k
    # = 150k -> safe bid clamped to 0, with the per-category breakdown.
    res = _safe_bid("t-delta")
    assert res["max_safe_bid"] == 0
    assert res["base_price_obligations"] == 150000
    by_cat = res["category_obligations"]
    assert by_cat["cat-icon"]["remaining_obligation"] == 50000
    assert by_cat["cat-a"]["remaining_obligation"] == 60000
    assert by_cat["cat-b"]["remaining_obligation"] == 30000
    assert by_cat["cat-c"]["remaining_obligation"] == 10000


# ---------------------------------------------------------------- Summary endpoint

def test_summary_carries_categories_counts_and_adjusted_figures(fake_db):
    res = _summary("A")
    assert res["total_teams"] == 3
    assert {c["id"] for c in res["categories"]} == {"cat-icon", "cat-a", "cat-b", "cat-c"}
    icon = next(c for c in res["categories"] if c["id"] == "cat-icon")
    assert (icon["min_players"], icon["max_players"], icon["base_price"]) == (1, 1, 50000)
    by_id = {t["team_id"]: t for t in res["teams"]}
    # Alpha: 150k - (80k - 20k) = 90k for an A player.
    assert by_id["t-alpha"]["max_safe_bid"] == 90000
    assert by_id["t-alpha"]["category_counts"] == {
        "cat-icon": 1, "cat-a": 2, "cat-b": 1, "cat-c": 0,
    }
    # Gamma met every minimum: 70k == remaining.
    assert by_id["t-gamma"]["max_safe_bid"] == 70000
    # Delta: obligations exceed remaining -> 0.
    assert by_id["t-delta"]["max_safe_bid"] == 0


def test_summary_without_category_uses_unadjusted_obligations(fake_db):
    res = _summary()
    by_id = {t["team_id"]: t for t in res["teams"]}
    assert by_id["t-alpha"]["max_safe_bid"] == 70000
    assert by_id["t-gamma"]["max_safe_bid"] == 70000
    assert by_id["t-delta"]["max_safe_bid"] == 0
