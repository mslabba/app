"""
Stored serial numbers, Firestore half (issue #91).

Drives server.py's Firestore helpers against an in-memory fake
Firestore — no live Firestore, no credentials. Mirrors the mocked
verification used for issue #89. The fake transaction emulates
Firestore's serializable transactions: reads record document
versions, the commit applies buffered writes only if nothing read
changed, otherwise it raises Aborted so @firestore.transactional
retries — the same contract the real server provides. Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_serial_numbers_firestore.py -v
"""

from __future__ import annotations

import os
import sys
import threading
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from google.api_core import exceptions as api_exceptions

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

    def where(self, field, _op, value):
        # Chained filters, as the safe-bid query uses
        # .where('sold_to_team_id', '==', ...).where('status', '==', 'sold').
        return _Query([d for d in self._docs if d.to_dict().get(field) == value])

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
    """Emulates a Firestore transaction: buffered writes, commit only
    if nothing read since begin changed (else Aborted → the real
    @firestore.transactional decorator retries)."""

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
        # Mirrors the real client: Transaction.get yields snapshots.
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
    assert result == {
        "assigned": 3,
        "repaired": 0,
        "already_numbered": 2,
        "total_players": 5,
    }
    players = fake_db.collection("players")._docs
    assert players["p3"]["serial_number"] == 103  # approved first
    assert players["p4"]["serial_number"] == 104  # approved second
    assert players["p5"]["serial_number"] == 105  # no registration: last
    assert players["p1"]["serial_number"] == 101  # untouched
    assert players["p2"]["serial_number"] == 102  # untouched

    again = server._backfill_serial_numbers_firestore("ev1")
    assert again == {
        "assigned": 0,
        "repaired": 0,
        "already_numbered": 5,
        "total_players": 5,
    }


def test_backfill_repairs_duplicate_serials_and_leaves_unique_ones(fake_db):
    # p1 and p2 share serial 102; p1 was approved first so it keeps
    # the number, p2 is renumbered after the highest serial (105).
    # p5 is unnumbered and approved after p2, so it follows p2.
    players = fake_db.collection("players")._docs
    players["p1"]["serial_number"] = 102
    players["p2"]["serial_number"] = 102
    players["p3"]["serial_number"] = 103
    players["p4"]["serial_number"] = 104
    regs = fake_db.collection("player_registrations")._docs
    regs["r1"] = {
        "id": "r1",
        "event_id": "ev1",
        "status": "approved",
        "player_id": "p1",
        "approved_at": "2026-11-19T10:00:00+00:00",
    }
    regs["r2"] = {
        "id": "r2",
        "event_id": "ev1",
        "status": "approved",
        "player_id": "p2",
        "approved_at": "2026-11-20T10:00:00+00:00",
    }
    # p5 has no registration: sorts last.
    result = server._backfill_serial_numbers_firestore("ev1")
    assert result == {
        "assigned": 2,
        "repaired": 1,
        "already_numbered": 3,
        "total_players": 5,
    }
    assert players["p1"]["serial_number"] == 102  # first approved: keeps it
    assert players["p2"]["serial_number"] == 105  # duplicate: renumbered
    assert players["p5"]["serial_number"] == 106  # unnumbered: after p2
    assert players["p3"]["serial_number"] == 103  # untouched
    assert players["p4"]["serial_number"] == 104  # untouched
    assert (
        fake_db.collection("events")._docs["ev1"]["last_serial_number"] == 106
    )

    # Re-running finds nothing to do.
    again = server._backfill_serial_numbers_firestore("ev1")
    assert again == {
        "assigned": 0,
        "repaired": 0,
        "already_numbered": 5,
        "total_players": 5,
    }


def test_allocate_serials_are_distinct_and_sequential_under_parallel_calls(
    fake_db,
):
    # The bug: parallel bulk approvals all read the same max and got the
    # same serial. The transactional counter must serialize them.
    results = []
    errors = []

    def _alloc():
        try:
            results.append(server._allocate_serial_firestore("ev1"))
        except Exception as e:  # noqa: BLE001 - surfaced below
            errors.append(e)

    threads = [threading.Thread(target=_alloc) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert errors == []
    assert sorted(results) == [103, 104, 105, 106, 107, 108, 109, 110]
    assert (
        fake_db.collection("events")._docs["ev1"]["last_serial_number"] == 110
    )


def test_allocate_seeds_counter_from_highest_serial(fake_db):
    # No counter yet on the event: the first allocation seeds from the
    # highest serial already assigned (102) and continues from there.
    assert server._allocate_serial_firestore("ev1") == 103
    assert server._allocate_serial_firestore("ev1") == 104
    assert (
        fake_db.collection("events")._docs["ev1"]["last_serial_number"] == 104
    )


def test_allocate_never_goes_below_starting_number(fake_db):
    fake_db.collection("events")._docs["ev1"]["serial_starting_number"] = 500
    assert server._allocate_serial_firestore("ev1") == 500


def test_reserve_block_assigns_sequential_numbers(fake_db):
    first = server._alloc_serials_firestore("ev1", 3)
    assert first == 103
    assert server._allocate_serial_firestore("ev1") == 106


def test_backfill_missing_event_raises(fake_db):
    with pytest.raises(ValueError, match="Event not found"):
        server._backfill_serial_numbers_firestore("nope")
