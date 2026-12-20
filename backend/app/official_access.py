"""
Official access grants: private link + PIN per official, no account.

An organiser generates a grant for one assigned official (one match,
one role). The link carries an unguessable token; the PIN is a second
factor the organiser shares separately. Only hashes are stored:

- link token: SHA-256 of a 32-byte urlsafe token
- PIN: PBKDF2-HMAC-SHA256 with a per-grant salt
- session token (issued after a correct PIN): SHA-256, single active
  session per grant — signing in again replaces the old session, and
  revoking/regenerating kills it immediately.

Expiry rule: a grant is valid until 24 hours after its match is
closed, and never longer than 30 days from creation (absolute cap),
whichever comes first. The organiser can revoke at any time;
regenerating revokes the previous grant for that match + role.

PIN rate limiting: 5 wrong attempts lock PIN entry for 15 minutes
(the counter then resets, so the official gets a fresh 5 after the
lock). The link token itself is unguessable, so PIN guessing also
needs the private link.

Pure module: no database, no network — server.py owns storage
(Postgres JSONB rows or Firestore documents, same record shape).
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from app.tournament import OFFICIAL_ROLES

PIN_LENGTH = 6
MAX_FAILED_PIN_ATTEMPTS = 5
PIN_LOCK_MINUTES = 15
SESSION_HOURS = 12
GRANT_ABSOLUTE_DAYS = 30
CLOSED_GRACE_HOURS = 24

_ROLE_LABELS = dict(OFFICIAL_ROLES)


def role_label(role: str) -> str:
    return _ROLE_LABELS.get(role, role)


def is_valid_role(role: Any) -> bool:
    return role in _ROLE_LABELS


def actor_label(official_name: str, role: str) -> str:
    """Audit-trail attribution, e.g. 'Ravi — Umpire 1'."""
    return f"{official_name} — {role_label(role)}"


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(str(token).encode()).hexdigest()


def new_pin() -> str:
    return "".join(secrets.choice("0123456789") for _ in range(PIN_LENGTH))


def _pin_digest(pin: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", str(pin).encode(), bytes.fromhex(salt), 120_000
    ).hex()


def make_grant(
    *,
    event_id: str,
    match_id: str,
    role: str,
    official_name: str,
    now: datetime,
    id_factory=None,
) -> tuple[dict[str, Any], str, str]:
    """A fresh grant record plus the one-time (token, pin) plaintext.

    The plaintext is returned exactly once, for the organiser to copy;
    only hashes go into the stored record.
    """
    token = new_token()
    pin = new_pin()
    salt = secrets.token_hex(16)
    grant = {
        "id": (id_factory or (lambda: str(uuid.uuid4())))(),
        "event_id": event_id,
        "match_id": match_id,
        "role": role,
        "official_name": official_name,
        "token_hash": hash_token(token),
        "pin_salt": salt,
        "pin_hash": _pin_digest(pin, salt),
        "session_hash": None,
        "session_expires_at": None,
        "status": "active",
        "failed_attempts": 0,
        "locked_until": None,
        "expires_at": (now + timedelta(days=GRANT_ABSOLUTE_DAYS)).isoformat(),
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
        "last_used_at": None,
        "revoked_at": None,
    }
    return grant, token, pin


def verify_pin(grant: dict[str, Any], pin: Any) -> bool:
    if not isinstance(pin, str) or not pin.isdigit():
        return False
    expected = grant.get("pin_hash") or ""
    return hmac.compare_digest(_pin_digest(pin, grant.get("pin_salt") or ""), expected)


def _parse_dt(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def effective_expiry(grant: dict[str, Any], match: Optional[dict]) -> Optional[datetime]:
    """min(created + 30 days, match closed_at + 24h)."""
    expiry = _parse_dt(grant.get("expires_at"))
    closed_at = _parse_dt((match or {}).get("closed_at"))
    if closed_at:
        grace = closed_at + timedelta(hours=CLOSED_GRACE_HOURS)
        expiry = grace if expiry is None else min(expiry, grace)
    return expiry


def grant_state(grant: dict[str, Any], match: Optional[dict], now: datetime) -> str:
    """'active' | 'revoked' | 'expired'."""
    if grant.get("status") != "active":
        return "revoked"
    expiry = effective_expiry(grant, match)
    if expiry is not None and now >= expiry:
        return "expired"
    return "active"


def pin_locked_until(grant: dict[str, Any], now: datetime) -> Optional[datetime]:
    locked = _parse_dt(grant.get("locked_until"))
    return locked if locked and now < locked else None


def register_failed_pin(grant: dict[str, Any], now: datetime) -> bool:
    """Count a wrong PIN; True when this attempt triggers the lock."""
    grant["failed_attempts"] = int(grant.get("failed_attempts") or 0) + 1
    if grant["failed_attempts"] >= MAX_FAILED_PIN_ATTEMPTS:
        grant["locked_until"] = (now + timedelta(minutes=PIN_LOCK_MINUTES)).isoformat()
        # Fresh allowance after the lock expires.
        grant["failed_attempts"] = 0
        return True
    return False


def start_session(
    grant: dict[str, Any], match: Optional[dict], now: datetime
) -> str:
    """Issue the single active session; returns the plaintext token."""
    token = new_token()
    expiry = now + timedelta(hours=SESSION_HOURS)
    grant_expiry = effective_expiry(grant, match)
    if grant_expiry is not None:
        expiry = min(expiry, grant_expiry)
    grant["session_hash"] = hash_token(token)
    grant["session_expires_at"] = expiry.isoformat()
    grant["failed_attempts"] = 0
    grant["locked_until"] = None
    grant["last_used_at"] = now.isoformat()
    return token


def session_valid(grant: dict[str, Any], session_token: Any, now: datetime) -> bool:
    if not session_token or not grant.get("session_hash"):
        return False
    if not hmac.compare_digest(hash_token(str(session_token)), grant["session_hash"]):
        return False
    expiry = _parse_dt(grant.get("session_expires_at"))
    return expiry is not None and now < expiry


def revoke_grant(grant: dict[str, Any], now: datetime) -> None:
    grant["status"] = "revoked"
    grant["revoked_at"] = now.isoformat()
    grant["session_hash"] = None
    grant["session_expires_at"] = None


def public_view(grant: dict[str, Any], match: Optional[dict], now: datetime) -> dict[str, Any]:
    """Grant as the organiser may see it — never any hash or secret."""
    expiry = effective_expiry(grant, match)
    return {
        "id": grant.get("id"),
        "event_id": grant.get("event_id"),
        "match_id": grant.get("match_id"),
        "role": grant.get("role"),
        "role_label": role_label(grant.get("role") or ""),
        "official_name": grant.get("official_name"),
        "state": grant_state(grant, match, now),
        "pin_locked": pin_locked_until(grant, now) is not None,
        "expires_at": expiry.isoformat() if expiry else None,
        "created_at": grant.get("created_at"),
        "last_used_at": grant.get("last_used_at"),
        "revoked_at": grant.get("revoked_at"),
    }
