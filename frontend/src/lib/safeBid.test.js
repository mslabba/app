import { saleExceedsSafeBid, safeBidBlockMessage } from './safeBid';

const SAFE_BID = {
  max_safe_bid: 400000,
  max_safe_bid_with_buffer: 340000,
  remaining_budget: 1000000,
  base_price_obligations: 600000,
  can_bid_safely: true,
};

describe('saleExceedsSafeBid', () => {
  it('blocks a price above the max safe bid', () => {
    expect(saleExceedsSafeBid(400001, SAFE_BID)).toBe(true);
  });

  it('allows a price exactly at the max safe bid', () => {
    expect(saleExceedsSafeBid(400000, SAFE_BID)).toBe(false);
  });

  it('allows a price below the max safe bid', () => {
    expect(saleExceedsSafeBid(250000, SAFE_BID)).toBe(false);
  });

  it('never blocks when the safe bid is unavailable', () => {
    expect(saleExceedsSafeBid(99999999, null)).toBe(false);
    expect(saleExceedsSafeBid(99999999, {})).toBe(false);
  });
});

describe('safeBidBlockMessage', () => {
  it('names the price, team and max safe bid when blocked', () => {
    const message = safeBidBlockMessage(450000, 'Kochi Strikers', SAFE_BID);
    expect(message).toContain('Sale blocked');
    expect(message).toContain('Kochi Strikers');
    expect(message).toContain('400,000');
    expect(message).toContain('450,000');
    expect(message).toContain('600,000');
  });

  it('returns null when the sale is allowed', () => {
    expect(safeBidBlockMessage(400000, 'Kochi Strikers', SAFE_BID)).toBeNull();
    expect(safeBidBlockMessage(99999999, 'Kochi Strikers', null)).toBeNull();
  });
});
