"""Operator-bidding increment rules (issue #94).

Pure functions — no database, no I/O — so the same rules can be used by
the API (server.py) and unit-tested without a database.

Rule format (stored per event in ``Event.rules.bid_increment_tiers``)::

    [
        {"up_to": 50000, "increment": 5000},
        {"up_to": 100000, "increment": 10000},
        {"up_to": None, "increment": 20000},
    ]

Semantics: a tier applies while the *current* bid is strictly below its
``up_to``. The last tier must be open-ended (``up_to`` is ``None``) so
there is always an increment. The first bid of a lot — no current bid
yet — is the player's base price.

Example from the issue (base price 10k): first bid 10k, next 15k
(+5k while under 50k), at 50k the step becomes +10k, at 100k +20k.
"""

from __future__ import annotations

from typing import Any, Optional

# Default tiers from issue #94: +5k until 50k, +10k until 100k, +20k after.
DEFAULT_BID_INCREMENT_TIERS: list[dict[str, Optional[int]]] = [
    {"up_to": 50000, "increment": 5000},
    {"up_to": 100000, "increment": 10000},
    {"up_to": None, "increment": 20000},
]


def _as_int(value: Any) -> Optional[int]:
    """Coerce a JSON value to a positive int, or None when unusable."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, float) and value.is_integer():
        return int(value) if value > 0 else None
    if isinstance(value, str):
        try:
            parsed = int(value.strip())
        except (TypeError, ValueError):
            return None
        return parsed if parsed > 0 else None
    return None


def normalize_tiers(raw: Any) -> list[dict[str, Optional[int]]]:
    """Normalize stored tier config to a validated list.

    Returns a deep copy of the default tiers when ``raw`` is missing,
    empty, or fails validation — the operator panel must always have a
    rule to bid by, never crash on a bad config.
    """
    if not isinstance(raw, list) or not raw:
        return [dict(t) for t in DEFAULT_BID_INCREMENT_TIERS]
    tiers: list[dict[str, Optional[int]]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            return [dict(t) for t in DEFAULT_BID_INCREMENT_TIERS]
        increment = _as_int(entry.get("increment"))
        if increment is None:
            return [dict(t) for t in DEFAULT_BID_INCREMENT_TIERS]
        up_to_raw = entry.get("up_to")
        if up_to_raw is None:
            up_to: Optional[int] = None
        else:
            up_to = _as_int(up_to_raw)
            if up_to is None:
                return [dict(t) for t in DEFAULT_BID_INCREMENT_TIERS]
        tiers.append({"up_to": up_to, "increment": increment})
    try:
        validate_tiers(tiers)
    except ValueError:
        return [dict(t) for t in DEFAULT_BID_INCREMENT_TIERS]
    return tiers


def validate_tiers(tiers: list[dict[str, Optional[int]]]) -> None:
    """Raise ValueError unless ``tiers`` is a usable rule set.

    Rules: non-empty; every increment a positive int; ``up_to`` is a
    positive int or None; only the last tier may be open-ended
    (``up_to`` None); ``up_to`` values strictly increasing.
    """
    if not isinstance(tiers, list) or not tiers:
        raise ValueError("Bid increment tiers must be a non-empty list")
    prev_up_to: Optional[int] = None
    for i, tier in enumerate(tiers):
        if not isinstance(tier, dict):
            raise ValueError(f"Tier {i} must be an object")
        increment = tier.get("increment")
        if not isinstance(increment, int) or isinstance(increment, bool) or increment <= 0:
            raise ValueError(f"Tier {i} increment must be a positive integer")
        up_to = tier.get("up_to")
        if up_to is None:
            if i != len(tiers) - 1:
                raise ValueError("Only the last tier may be open-ended (up_to null)")
        else:
            if not isinstance(up_to, int) or isinstance(up_to, bool) or up_to <= 0:
                raise ValueError(f"Tier {i} up_to must be a positive integer or null")
            if prev_up_to is not None and up_to <= prev_up_to:
                raise ValueError("Tier up_to values must be strictly increasing")
            prev_up_to = up_to
    if tiers[-1].get("up_to") is not None:
        raise ValueError("The last tier must be open-ended (up_to null)")


def increment_for(current_bid: int, tiers: Optional[Any] = None) -> int:
    """Bid increment that applies at ``current_bid`` under ``tiers``."""
    normalized = normalize_tiers(tiers)
    for tier in normalized:
        up_to = tier["up_to"]
        if up_to is None or current_bid < up_to:
            return tier["increment"]
    # Unreachable: normalize_tiers guarantees an open-ended last tier.
    return normalized[-1]["increment"]


def next_bid_amount(
    current_bid: Optional[int],
    base_price: int,
    tiers: Optional[Any] = None,
) -> int:
    """Next bid amount for a lot.

    No current bid yet -> the player's base price (the opening call).
    Otherwise current bid + the increment for the tier it sits in.
    """
    if base_price is None or int(base_price) <= 0:
        raise ValueError("Base price must be a positive integer")
    if current_bid is None or int(current_bid) <= 0:
        return int(base_price)
    return int(current_bid) + increment_for(int(current_bid), tiers)
