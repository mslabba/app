"""
Stored serial numbers, Firestore half (issue #91).

Drives server.py's Firestore helpers against an in-memory fake
Firestore — no live Firestore, no credentials. Mirrors the mocked
verification used for issue #89. Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_serial_numbers_firestore.py -v
"""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

import server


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
        self._collection._docs[self._doc_id].update(fields)

    def set(self, data):
        self._collection._docs[self._doc_id] = dict(data)


class _Collection:
    def __init__(self, docs):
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
        self._collections = {
            name: _Collection(docs) for name, docs in collections.items()
        }

    def collection(self, name):
        return self._collections.setdefault(name, _Collection([]))


@pytest.fixture()
def fake_db(monkeypatch):
    db = _FakeFirestore(
        {
            "events": [
                {"id": "ev1", "name": "Test Cup", "serial_starting_number": 101}
            ],
            "categories": [
                {"id": "cat1", "event_id": "ev1", "name": "A"},
                {"id": "cat2", "event_id": "ev1", "name": "B"},
            ],
            "players": [
                # Linked via event_id (new approvals).
                {
                    "id": "p1",
                    "event_id": "ev1",
                    "category_id": "cat1",
                    "serial_number": 101,
                },
                # Linked via category only (old approvals) — still counts.
                {"id": "p2", "category_id": "cat1", "serial_number": 102},
                # Unnumbered, approved earliest.
                {"id": "p3", "category_id": "cat2"},
                # Unnumbered, approved later.
                {"id": "p4", "category_id": "cat1"},
                # Unnumbered, no registration at all — sorts last.
                {"id": "p5", "category_id": "cat2"},
            ],
            "player_registrations": [
                {
                    "id": "r3",
                    "event_id": "ev1",
                    "status": "approved",
                    "player_id": "p3",
                    "approved_at": "2026-11-20T10:00:00+00:00",
                },
                {
                    "id": "r4",
                    "event_id": "ev1",
                    "status": "approved",
                    "player_id": "p4",
                    "approved_at": "2026-11-21T10:00:00+00:00",
                },
                {
                    "id": "r9",
                    "event_id": "ev1",
                    "status": "pending_approval",
                    "player_id": None,
                },
            ],
        }
    )
    monkeypatch.setattr(server, "db", db)
    return db


def test_next_serial_uses_highest_across_both_link_styles(fake_db):
    assert server._next_serial_number_firestore("ev1") == 103


def test_next_serial_respects_starting_number_when_nothing_assigned(fake_db):
    fake_db.collection("players")._docs = {}
    assert server._next_serial_number_firestore("ev1") == 101


def test_next_serial_never_goes_below_start(fake_db):
    fake_db.collection("events")._docs["ev1"]["serial_starting_number"] = 500
    assert server._next_serial_number_firestore("ev1") == 500


def test_backfill_assigns_in_approval_order_and_is_idempotent(fake_db):
    result = server._backfill_serial_numbers_firestore("ev1")
    assert result == {"assigned": 3, "already_numbered": 2, "total_players": 5}
    players = fake_db.collection("players")._docs
    assert players["p3"]["serial_number"] == 103  # approved first
    assert players["p4"]["serial_number"] == 104  # approved second
    assert players["p5"]["serial_number"] == 105  # no registration: last
    assert players["p1"]["serial_number"] == 101  # untouched
    assert players["p2"]["serial_number"] == 102  # untouched

    again = server._backfill_serial_numbers_firestore("ev1")
    assert again == {"assigned": 0, "already_numbered": 5, "total_players": 5}


def test_backfill_missing_event_raises(fake_db):
    with pytest.raises(ValueError, match="Event not found"):
        server._backfill_serial_numbers_firestore("nope")
