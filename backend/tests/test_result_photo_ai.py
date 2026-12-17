"""
Result-photo parsing (CricHeroes summary -> structured result).

The Groq vision provider is mocked everywhere — no real network call,
no real key. Covers: full summary parsed into the contract shape,
partial fields -> nulls + notes, provider failure -> 502 with the
photo still stored and no result saved, and the not-configured error.

Run: cd backend && export PYTHONPATH=. && .venv/bin/python -m pytest tests/test_result_photo_ai.py -v
"""

from __future__ import annotations

import asyncio
import copy
import json
import os
import sys
from io import BytesIO

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers

import server
from app.result_photo_ai import (
    DEFAULT_VISION_MODEL,
    ResultPhotoNotConfiguredError,
    ResultPhotoParseError,
    parse_result_photo,
)

FULL_REPLY = {
    "team_a": "Pro A",
    "team_b": "Pro B",
    "innings": [
        {"team": "Pro A", "runs": 145, "wickets": 6, "overs": 12},
        {"team": "Pro B", "runs": 146, "wickets": 4, "overs": 11.3},
    ],
    "winner": "Pro B",
    "margin_text": "Pro B won by 6 wickets",
    "man_of_match": "Star Batter",
    "toss": {"winner": "Pro A", "decision": "bat"},
}


class _FakeResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload or {}

    def json(self):
        return self._payload


def _groq_reply(reply, calls=None):
    def post(url, headers=None, timeout=None, **kwargs):
        if calls is not None:
            calls.append(
                {"url": url, "headers": headers, "json": kwargs.get("json")}
            )
        content = reply if isinstance(reply, str) else json.dumps(reply)
        return _FakeResponse(200, {"choices": [{"message": {"content": content}}]})

    return post


# ---------------------------------------------------------------- provider unit

def test_full_cricheroes_summary_parsed_into_contract_shape():
    calls = []
    outcome = parse_result_photo(
        b"\xff\xd8fake-jpeg",
        "image/jpeg",
        api_key="test-key",
        http_post=_groq_reply(FULL_REPLY, calls),
    )
    assert outcome["parsed"] == FULL_REPLY
    assert outcome["notes"] == []

    payload = calls[0]["json"]
    assert payload["model"] == DEFAULT_VISION_MODEL
    content = payload["messages"][1]["content"]
    image_part = next(p for p in content if p["type"] == "image_url")
    assert image_part["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_partial_fields_come_back_null_with_notes():
    outcome = parse_result_photo(
        b"img",
        "image/png",
        api_key="test-key",
        http_post=_groq_reply(
            {
                "team_a": "Pro A",
                "team_b": None,
                "innings": [
                    {"team": "Pro A", "runs": "120", "wickets": 10, "overs": "10.2"},
                    {"team": "Pro B", "runs": None, "wickets": None, "overs": None},
                ],
                "winner": None,
                "margin_text": None,
                "man_of_match": None,
                "toss": None,
            }
        ),
    )
    parsed = outcome["parsed"]
    assert parsed["team_a"] == "Pro A"
    assert parsed["team_b"] is None
    assert parsed["winner"] is None
    assert parsed["innings"] == [
        {"team": "Pro A", "runs": 120, "wickets": 10, "overs": 10.2}
    ]
    assert outcome["notes"]  # every gap is named for manual fill-in


def test_provider_failure_and_missing_key(monkeypatch):
    with pytest.raises(ResultPhotoParseError):
        parse_result_photo(
            b"img",
            "image/jpeg",
            api_key="test-key",
            http_post=lambda *a, **k: _FakeResponse(500, {}),
        )
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(ResultPhotoNotConfiguredError):
        parse_result_photo(b"img", "image/jpeg", http_post=_groq_reply(FULL_REPLY))


# ---------------------------------------------------------------- endpoint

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


USER = {"uid": "org-1", "role": "super_admin"}
EVENT_ID = "test-event-1"
MATCH_ID = "test-match-1"


@pytest.fixture()
def endpoint(monkeypatch):
    db = _FakeFirestore(
        {
            "users": [{"id": "org-1", "uid": "org-1", "role": "super_admin"}],
            "events": [
                {"id": EVENT_ID, "name": "Test", "created_by": "org-1"}
            ],
            "tournament_matches": [
                {
                    "id": MATCH_ID,
                    "event_id": EVENT_ID,
                    "match_number": 1,
                    "team_a": "Pro A",
                    "team_b": "Pro B",
                    "status": "live",
                    "innings": [],
                    "result": None,
                    "result_photo_url": None,
                    "result_photo_parsed": None,
                    "checklist": [],
                }
            ],
        }
    )
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "_USE_POSTGRES", False)
    monkeypatch.setattr(server, "_pg", None)
    monkeypatch.setattr(
        server,
        "upload_data_uri_to_cloudinary",
        lambda data_uri, folder="match_results": "https://cdn.example/result.jpg",
    )
    return db


def _upload():
    return UploadFile(
        file=BytesIO(b"\xff\xd8fake-jpeg"),
        filename="summary.jpg",
        headers=Headers({"content-type": "image/jpeg"}),
    )


def _stored_match(db):
    return db.collection("tournament_matches").document(MATCH_ID).get().to_dict()


def test_parse_photo_stores_photo_and_parse_but_never_a_result(endpoint, monkeypatch):
    monkeypatch.setattr(
        server,
        "_parse_result_photo",
        lambda image_bytes, content_type: {"parsed": FULL_REPLY, "notes": []},
    )
    outcome = asyncio.run(
        server.parse_match_result_photo(EVENT_ID, MATCH_ID, _upload(), USER)
    )
    assert outcome["parsed"] == FULL_REPLY
    assert outcome["photo_url"] == "https://cdn.example/result.jpg"
    assert outcome["notes"] == []

    stored = _stored_match(endpoint)
    assert stored["result_photo_url"] == "https://cdn.example/result.jpg"
    assert stored["result_photo_parsed"] == FULL_REPLY
    # Audit trail only — the organiser still confirms the result.
    assert stored["result"] is None
    assert stored["status"] == "live"


def test_parse_failure_is_502_photo_still_stored_no_result(endpoint, monkeypatch):
    def fail(image_bytes, content_type):
        raise server._ResultPhotoParseError("AI service returned HTTP 500")

    monkeypatch.setattr(server, "_parse_result_photo", fail)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            server.parse_match_result_photo(EVENT_ID, MATCH_ID, _upload(), USER)
        )
    assert exc.value.status_code == 502
    stored = _stored_match(endpoint)
    assert stored["result_photo_url"] == "https://cdn.example/result.jpg"
    assert stored["result"] is None


def test_not_configured_is_clear_error_photo_still_stored(endpoint, monkeypatch):
    def fail(image_bytes, content_type):
        raise server._ResultPhotoNotConfiguredError(
            "Result photo parsing is not configured — add GROQ_API_KEY, "
            "or enter the result manually"
        )

    monkeypatch.setattr(server, "_parse_result_photo", fail)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            server.parse_match_result_photo(EVENT_ID, MATCH_ID, _upload(), USER)
        )
    assert exc.value.status_code == 503
    assert "GROQ_API_KEY" in exc.value.detail
    assert _stored_match(endpoint)["result_photo_url"]


def test_storage_failure_does_not_fail_the_parse(endpoint, monkeypatch):
    monkeypatch.setattr(
        server, "upload_data_uri_to_cloudinary", lambda *a, **k: None
    )
    monkeypatch.setattr(
        server,
        "_parse_result_photo",
        lambda image_bytes, content_type: {"parsed": FULL_REPLY, "notes": []},
    )
    outcome = asyncio.run(
        server.parse_match_result_photo(EVENT_ID, MATCH_ID, _upload(), USER)
    )
    assert outcome["parsed"] == FULL_REPLY
    assert outcome["photo_url"] is None
    assert any("could not be stored" in n for n in outcome["notes"])
