import React from 'react';
import { categoryMaxWarningMessage, safeBidExceededWarningMessage, teamCategoryLimit } from './safeBidWarnings';

const ICON_LIMIT = {
  category_id: 'cat-icon',
  category_name: 'Icon',
  min_players: 1,
  max_players: 1,
  current_count: 1,
  remaining_slots: 0,
  at_max: true,
};

const A_LIMIT = {
  category_id: 'cat-a',
  category_name: 'A',
  min_players: 4,
  max_players: 6,
  current_count: 2,
  remaining_slots: 4,
  at_max: false,
};

const SAFE_BID = {
  max_safe_bid: 70000,
  base_price_obligations: 80000,
  remaining_budget: 150000,
};

describe('categoryMaxWarningMessage', () => {
  it('warns when the team is already at the category maximum', () => {
    expect(categoryMaxWarningMessage('Alpha', ICON_LIMIT)).toBe(
      'Alpha already has 1 Icon player (max 1) — this category is complete for them.'
    );
  });

  it('is silent below the maximum', () => {
    expect(categoryMaxWarningMessage('Alpha', A_LIMIT)).toBeNull();
  });

  it('is silent with no limit data', () => {
    expect(categoryMaxWarningMessage('Alpha', null)).toBeNull();
    expect(categoryMaxWarningMessage('Alpha', undefined)).toBeNull();
  });
});

describe('safeBidExceededWarningMessage', () => {
  it('warns when the price exceeds the safe bid', () => {
    expect(safeBidExceededWarningMessage(90000, 'Alpha', SAFE_BID)).toBe(
      "Sale price ₹90,000 is above Alpha's safe bid of ₹70,000 — they must keep ₹80,000 in reserve for players they still need to buy."
    );
  });

  it('is silent at exactly the safe bid', () => {
    expect(safeBidExceededWarningMessage(70000, 'Alpha', SAFE_BID)).toBeNull();
  });

  it('is silent below the safe bid', () => {
    expect(safeBidExceededWarningMessage(20000, 'Alpha', SAFE_BID)).toBeNull();
  });

  it('is silent when the safe bid could not be computed', () => {
    expect(safeBidExceededWarningMessage(90000, 'Alpha', null)).toBeNull();
    expect(safeBidExceededWarningMessage(90000, 'Alpha', {})).toBeNull();
  });
});

describe('teamCategoryLimit', () => {
  const categories = [
    { id: 'cat-icon', name: 'Icon', min_players: 1, max_players: 1, base_price: 50000 },
    { id: 'cat-c', name: 'C', min_players: 2, max_players: 3, base_price: 5000 },
  ];

  it('reads each category’s own configured maximum', () => {
    // Icon caps at 1, C caps at 3 — nothing hardcoded to either.
    expect(teamCategoryLimit({ 'cat-icon': 1, 'cat-c': 3 }, categories, 'cat-icon')).toEqual({
      category_id: 'cat-icon',
      category_name: 'Icon',
      min_players: 1,
      max_players: 1,
      current_count: 1,
      remaining_slots: 0,
      at_max: true,
    });
    expect(teamCategoryLimit({ 'cat-icon': 1, 'cat-c': 3 }, categories, 'cat-c')).toEqual({
      category_id: 'cat-c',
      category_name: 'C',
      min_players: 2,
      max_players: 3,
      current_count: 3,
      remaining_slots: 0,
      at_max: true,
    });
  });

  it('reports remaining slots below the maximum', () => {
    expect(teamCategoryLimit({ 'cat-icon': 0, 'cat-c': 2 }, categories, 'cat-c')).toEqual({
      category_id: 'cat-c',
      category_name: 'C',
      min_players: 2,
      max_players: 3,
      current_count: 2,
      remaining_slots: 1,
      at_max: false,
    });
  });

  it('returns null for an unknown category', () => {
    expect(teamCategoryLimit({}, categories, 'cat-nope')).toBeNull();
    expect(teamCategoryLimit({}, categories, null)).toBeNull();
  });
});
