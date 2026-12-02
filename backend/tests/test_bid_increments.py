"""
Pure unit tests for the operator-bidding increment rules (issue #94).

No database, no Firebase: imports only ``utils.bid_increments``
(stdlib-only). Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_bid_increments.py -v
"""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

from utils.bid_increments import (
    DEFAULT_BID_INCREMENT_TIERS,
    increment_for,
    next_bid_amount,
    normalize_tiers,
    validate_tiers,
)

EXAMPLE_TIERS = [
    {"up_to": 50000, "increment": 5000},
    {"up_to": 100000, "increment": 10000},
    {"up_to": None, "increment": 20000},
]


def test_default_tiers_match_issue_example():
    assert DEFAULT_BID_INCREMENT_TIERS == EXAMPLE_TIERS


def test_first_bid_is_base_price():
    # Team 1 bids first -> screen shows 10k from Team 1.
    assert next_bid_amount(None, 10000) == 10000
    assert next_bid_amount(0, 10000) == 10000


def test_issue_example_walkthrough():
    # 10k -> 15k -> ... -> 50k -> 60k -> ... -> 100k -> 120k.
    assert next_bid_amount(10000, 10000) == 15000
    assert next_bid_amount(15000, 10000) == 20000
    assert next_bid_amount(45000, 10000) == 50000
    assert next_bid_amount(50000, 10000) == 60000
    assert next_bid_amount(90000, 10000) == 100000
    assert next_bid_amount(100000, 10000) == 120000
    assert next_bid_amount(140000, 10000) == 160000


def test_tier_boundaries_are_exclusive():
    # A bid exactly at a boundary already uses the next tier's increment.
    assert increment_for(49999, EXAMPLE_TIERS) == 5000
    assert increment_for(50000, EXAMPLE_TIERS) == 10000
    assert increment_for(99999, EXAMPLE_TIERS) == 10000
    assert increment_for(100000, EXAMPLE_TIERS) == 20000


def test_custom_tiers():
    tiers = [
        {"up_to": 20000, "increment": 1000},
        {"up_to": None, "increment": 2000},
    ]
    assert next_bid_amount(None, 5000, tiers) == 5000
    assert next_bid_amount(5000, 5000, tiers) == 6000
    assert next_bid_amount(20000, 5000, tiers) == 22000
    assert next_bid_amount(100000, 5000, tiers) == 102000


def test_single_open_tier():
    tiers = [{"up_to": None, "increment": 10000}]
    assert next_bid_amount(30000, 10000, tiers) == 40000


def test_invalid_tiers_fall_back_to_default():
    assert normalize_tiers(None) == EXAMPLE_TIERS
    assert normalize_tiers([]) == EXAMPLE_TIERS
    assert normalize_tiers("not a list") == EXAMPLE_TIERS
    # Last tier must be open-ended.
    assert normalize_tiers([{"up_to": 50000, "increment": 5000}]) == EXAMPLE_TIERS
    # up_to must be strictly increasing.
    assert normalize_tiers([
        {"up_to": 100000, "increment": 5000},
        {"up_to": 50000, "increment": 10000},
        {"up_to": None, "increment": 20000},
    ]) == EXAMPLE_TIERS
    # Non-positive increments are invalid.
    assert normalize_tiers([
        {"up_to": 50000, "increment": 0},
        {"up_to": None, "increment": 20000},
    ]) == EXAMPLE_TIERS
    # Only the last tier may be open-ended.
    assert normalize_tiers([
        {"up_to": None, "increment": 5000},
        {"up_to": None, "increment": 20000},
    ]) == EXAMPLE_TIERS


def test_normalize_coerces_string_numbers_and_copies():
    tiers = normalize_tiers([
        {"up_to": "50000", "increment": "5000"},
        {"up_to": None, "increment": 10000},
    ])
    assert tiers == [
        {"up_to": 50000, "increment": 5000},
        {"up_to": None, "increment": 10000},
    ]
    tiers[0]["increment"] = 999
    assert DEFAULT_BID_INCREMENT_TIERS[0]["increment"] == 5000


def test_validate_tiers_rejects_bad_configs():
    with pytest.raises(ValueError):
        validate_tiers([])
    with pytest.raises(ValueError):
        validate_tiers([{"up_to": 50000, "increment": 5000}])
    with pytest.raises(ValueError):
        validate_tiers([
            {"up_to": 50000, "increment": 5000},
            {"up_to": 50000, "increment": 10000},
            {"up_to": None, "increment": 20000},
        ])
    with pytest.raises(ValueError):
        validate_tiers([
            {"up_to": None, "increment": 5000},
            {"up_to": None, "increment": 20000},
        ])
    with pytest.raises(ValueError):
        validate_tiers([{"up_to": None, "increment": -100}])


def test_next_bid_rejects_bad_base_price():
    with pytest.raises(ValueError):
        next_bid_amount(None, 0)
    with pytest.raises(ValueError):
        next_bid_amount(None, -5000)
