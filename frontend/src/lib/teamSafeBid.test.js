import { buildSafeBidMap, displayableSafeBid, hasCategoryData } from './teamSafeBid';

const WITH_CATEGORIES = {
  team_id: 't1',
  team_name: 'FIGLEAVES',
  remaining: 137000,
  max_safe_bid: 117000,
  base_price_obligations: 20000,
  category_status: {
    catA: {
      category_name: 'Pro A',
      base_price: 10000,
      min_required: 2,
      current_count: 1,
      remaining_needed: 1,
      remaining_obligation: 10000,
    },
    catB: {
      category_name: 'Pro B',
      base_price: 5000,
      min_required: 2,
      current_count: 1,
      remaining_needed: 1,
      remaining_obligation: 5000,
    },
  },
};

const NO_CATEGORIES = {
  ...WITH_CATEGORIES,
  team_id: 't2',
  max_safe_bid: 73000,
  base_price_obligations: 0,
  category_status: {},
};

describe('teamSafeBid', () => {
  it('shows the safe bid when computed from real category data', () => {
    expect(hasCategoryData(WITH_CATEGORIES)).toBe(true);
    expect(displayableSafeBid(WITH_CATEGORIES)).toBe(117000);
  });

  it('shows nothing when the backend saw no categories, even with a figure', () => {
    // The live backend returned max_safe_bid == remaining with an empty
    // category_status — that is the remaining purse, not an
    // obligations-adjusted safe bid, so it must not be displayed as one.
    expect(hasCategoryData(NO_CATEGORIES)).toBe(false);
    expect(displayableSafeBid(NO_CATEGORIES)).toBeNull();
  });

  it('shows nothing for a missing entry or a missing figure', () => {
    expect(displayableSafeBid(null)).toBeNull();
    expect(displayableSafeBid(undefined)).toBeNull();
    expect(displayableSafeBid({ ...WITH_CATEGORIES, max_safe_bid: null })).toBeNull();
    expect(displayableSafeBid({ ...WITH_CATEGORIES, category_status: null })).toBeNull();
  });

  it('builds a per-team map, keeping teams without real data as null', () => {
    const map = buildSafeBidMap({
      teams: [WITH_CATEGORIES, NO_CATEGORIES],
      total_teams: 2,
    });
    expect(map).toEqual({ t1: 117000, t2: null });
  });

  it('returns an empty map for a missing, failed or empty summary', () => {
    expect(buildSafeBidMap(null)).toEqual({});
    expect(buildSafeBidMap(undefined)).toEqual({});
    expect(buildSafeBidMap({})).toEqual({});
    expect(buildSafeBidMap({ teams: [], total_teams: 0 })).toEqual({});
  });
});
