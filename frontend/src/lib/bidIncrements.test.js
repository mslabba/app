/**
 * Unit tests for the operator-bidding increment rules (issue #94).
 * Mirror of backend/tests/test_bid_increments.py — same cases, same
 * expectations; the two engines must agree.
 */
import {
  DEFAULT_BID_INCREMENT_TIERS,
  incrementFor,
  nextBidAmount,
  normalizeTiers,
  validateTiers,
} from './bidIncrements';

const EXAMPLE_TIERS = [
  { up_to: 50000, increment: 5000 },
  { up_to: 100000, increment: 10000 },
  { up_to: null, increment: 20000 },
];

describe('bid increment rules (issue #94)', () => {
  test('default tiers match the issue example', () => {
    expect(DEFAULT_BID_INCREMENT_TIERS).toEqual(EXAMPLE_TIERS);
  });

  test('first bid is the base price', () => {
    expect(nextBidAmount(null, 10000)).toBe(10000);
    expect(nextBidAmount(0, 10000)).toBe(10000);
  });

  test('issue example walkthrough', () => {
    expect(nextBidAmount(10000, 10000)).toBe(15000);
    expect(nextBidAmount(45000, 10000)).toBe(50000);
    expect(nextBidAmount(50000, 10000)).toBe(60000);
    expect(nextBidAmount(90000, 10000)).toBe(100000);
    expect(nextBidAmount(100000, 10000)).toBe(120000);
    expect(nextBidAmount(140000, 10000)).toBe(160000);
  });

  test('tier boundaries are exclusive', () => {
    expect(incrementFor(49999, EXAMPLE_TIERS)).toBe(5000);
    expect(incrementFor(50000, EXAMPLE_TIERS)).toBe(10000);
    expect(incrementFor(99999, EXAMPLE_TIERS)).toBe(10000);
    expect(incrementFor(100000, EXAMPLE_TIERS)).toBe(20000);
  });

  test('custom tiers', () => {
    const tiers = [
      { up_to: 20000, increment: 1000 },
      { up_to: null, increment: 2000 },
    ];
    expect(nextBidAmount(null, 5000, tiers)).toBe(5000);
    expect(nextBidAmount(5000, 5000, tiers)).toBe(6000);
    expect(nextBidAmount(20000, 5000, tiers)).toBe(22000);
  });

  test('invalid tiers fall back to default', () => {
    expect(normalizeTiers(null)).toEqual(EXAMPLE_TIERS);
    expect(normalizeTiers([])).toEqual(EXAMPLE_TIERS);
    expect(normalizeTiers([{ up_to: 50000, increment: 5000 }])).toEqual(EXAMPLE_TIERS);
    expect(
      normalizeTiers([
        { up_to: 100000, increment: 5000 },
        { up_to: 50000, increment: 10000 },
        { up_to: null, increment: 20000 },
      ])
    ).toEqual(EXAMPLE_TIERS);
  });

  test('validateTiers rejects bad configs', () => {
    expect(() => validateTiers([])).toThrow();
    expect(() => validateTiers([{ up_to: 50000, increment: 5000 }])).toThrow();
    expect(() =>
      validateTiers([
        { up_to: null, increment: 5000 },
        { up_to: null, increment: 20000 },
      ])
    ).toThrow();
  });

  test('next bid rejects a bad base price', () => {
    expect(() => nextBidAmount(null, 0)).toThrow();
  });
});
