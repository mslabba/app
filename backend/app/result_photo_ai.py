"""
Result-photo parsing: a CricHeroes match-summary photo/screenshot in,
structured result fields out, via Groq's OpenAI-compatible chat API
with an image_url content part (base64 data URI).

Same provider/pattern as app.schedule_ai: the key comes ONLY from the
GROQ_API_KEY environment variable, the vision model from
GROQ_VISION_MODEL (default meta-llama/llama-4-scout-17b-16e-instruct,
a Groq vision model), and `http_post` is injectable so tests mock the
provider — no real network call, no real key needed. The key and the
image are never logged.

Partial extraction is expected and fine: fields the model cannot read
come back null with a note naming them, for the organiser to fill in
manually. This module never saves anything; the endpoint stores the
photo + raw parse as an audit trail and the organiser confirms the
result through the normal result endpoint.
"""

from __future__ import annotations

import base64
import json
import os
from typing import Any, Callable, Optional

import requests

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"
GROQ_TIMEOUT_SECONDS = 60

NOT_CONFIGURED_MESSAGE = (
    "Result photo parsing is not configured — add GROQ_API_KEY, "
    "or enter the result manually"
)


class ResultPhotoNotConfiguredError(ValueError):
    """GROQ_API_KEY is not set — photo parsing is unavailable."""


class ResultPhotoParseError(ValueError):
    """The provider call failed, or its reply was not usable."""


_SYSTEM_PROMPT = """You read a cricket match summary (typically a CricHeroes screenshot or a photo of a scorecard) and extract the result as JSON.

Return ONLY a JSON object. No other text, no markdown, no code fences. The object must match this schema exactly:
{
  "team_a": "string or null",
  "team_b": "string or null",
  "innings": [
    {"team": "string", "runs": integer, "wickets": integer, "overs": number}
  ],
  "winner": "string or null",
  "margin_text": "string or null",
  "man_of_match": "string or null",
  "toss": {"winner": "string", "decision": "bat" or "bowl"} or null
}

Rules:
- "team_a" and "team_b" are the two team names as shown. Use null for anything you cannot read — never guess.
- "innings" lists each innings in the order batted. "overs" is cricket notation: 11.3 means 11 overs and 3 balls. Wickets lost is the number after the slash in a score like 145/6. If a team was all out and no wickets figure is shown, wickets is 10.
- "winner" is the winning team name, or null for a tie / no result / unreadable.
- "margin_text" is the result line as shown, for example "Team X won by 24 runs" or "Team Y won by 5 wickets", or null if not shown.
- "man_of_match" is the player of the match name if shown, else null.
- "toss" only if the summary shows who won the toss and what they chose; decision is "bat" or "bowl". Otherwise null."""


def _strip_code_fences(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = text[3:]
        if text.lstrip().startswith("json"):
            text = text.lstrip()[4:]
        if text.rstrip().endswith("```"):
            text = text.rstrip()[:-3]
    return text.strip()


def _as_int(value: Any) -> Optional[int]:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    return None


def _as_overs(value: Any) -> Optional[float]:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return None
    return None


def _clean_str(value: Any) -> Optional[str]:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def normalise_parsed(raw: Any) -> tuple[dict[str, Any], list[str]]:
    """Coerce the model's reply into the contract shape.

    Missing/unreadable fields become null (innings entries that are
    unusable are dropped) and every gap is named in the notes, so the
    organiser knows exactly what to check/fill in.
    """
    if not isinstance(raw, dict):
        raise ResultPhotoParseError("AI reply was not a JSON object")
    notes: list[str] = []

    parsed: dict[str, Any] = {
        "team_a": _clean_str(raw.get("team_a")),
        "team_b": _clean_str(raw.get("team_b")),
        "innings": [],
        "winner": _clean_str(raw.get("winner")),
        "margin_text": _clean_str(raw.get("margin_text")),
        "man_of_match": _clean_str(raw.get("man_of_match")),
        "toss": None,
    }
    for field in ("team_a", "team_b", "winner", "margin_text", "man_of_match"):
        if parsed[field] is None:
            notes.append(f"Could not read {field.replace('_', ' ')} from the photo")

    raw_innings = raw.get("innings")
    if isinstance(raw_innings, list):
        for entry in raw_innings:
            if not isinstance(entry, dict):
                continue
            team = _clean_str(entry.get("team"))
            runs = _as_int(entry.get("runs"))
            wickets = _as_int(entry.get("wickets"))
            overs = _as_overs(entry.get("overs"))
            if team is None or runs is None or wickets is None or overs is None:
                notes.append(
                    "Dropped an innings line that could not be read completely"
                )
                continue
            parsed["innings"].append(
                {"team": team, "runs": runs, "wickets": wickets, "overs": overs}
            )
    if not parsed["innings"]:
        notes.append("Could not read any innings scores from the photo")

    raw_toss = raw.get("toss")
    if isinstance(raw_toss, dict):
        winner = _clean_str(raw_toss.get("winner"))
        decision_raw = _clean_str(raw_toss.get("decision"))
        decision = None
        if decision_raw:
            lowered = decision_raw.lower()
            if lowered.startswith("bat"):
                decision = "bat"
            elif lowered.startswith("bowl") or lowered.startswith("field"):
                decision = "bowl"
        if winner and decision:
            parsed["toss"] = {"winner": winner, "decision": decision}
        else:
            notes.append("Toss details in the photo could not be read completely")

    return parsed, notes


def parse_result_photo(
    image_bytes: bytes,
    content_type: str = "image/jpeg",
    api_key: Optional[str] = None,
    http_post: Optional[Callable[..., Any]] = None,
    model: Optional[str] = None,
) -> dict[str, Any]:
    """Parse one result photo. Returns {"parsed": {...}, "notes": [...]}.

    Raises ResultPhotoNotConfiguredError without a key, and
    ResultPhotoParseError on transport/provider/unusable-reply
    failures. The image and key are never logged or put in errors.
    """
    key = api_key if api_key is not None else os.environ.get("GROQ_API_KEY")
    if not key:
        raise ResultPhotoNotConfiguredError(NOT_CONFIGURED_MESSAGE)
    if not image_bytes:
        raise ResultPhotoParseError("The uploaded photo is empty")

    vision_model = (
        model or os.environ.get("GROQ_VISION_MODEL") or DEFAULT_VISION_MODEL
    )
    mime = content_type if content_type and content_type.startswith("image/") else "image/jpeg"
    data_uri = f"data:{mime};base64," + base64.b64encode(image_bytes).decode("ascii")

    post = http_post or requests.post
    payload = {
        "model": vision_model,
        "messages": [
            {"role": "system", "content": _SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "Extract the match result from this summary.",
                    },
                    {"type": "image_url", "image_url": {"url": data_uri}},
                ],
            },
        ],
        "temperature": 0,
        "response_format": {"type": "json_object"},
    }
    try:
        response = post(
            GROQ_API_URL,
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=GROQ_TIMEOUT_SECONDS,
        )
    except requests.RequestException as e:
        raise ResultPhotoParseError(f"Could not reach the AI service: {e}") from e

    if response.status_code != 200:
        raise ResultPhotoParseError(
            f"AI service returned HTTP {response.status_code}"
        )
    try:
        content = response.json()["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise ResultPhotoParseError(
            "AI service returned an unexpected response"
        ) from e
    if not isinstance(content, str) or not content.strip():
        raise ResultPhotoParseError("AI service returned an empty reply")
    try:
        raw = json.loads(_strip_code_fences(content))
    except (json.JSONDecodeError, TypeError) as e:
        raise ResultPhotoParseError(f"AI reply was not valid JSON: {e}") from e

    parsed, notes = normalise_parsed(raw)
    return {"parsed": parsed, "notes": notes}
