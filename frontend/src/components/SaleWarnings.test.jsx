import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SaleWarnings from './SaleWarnings';

const ICON_LIMIT = {
  category_id: 'cat-icon',
  category_name: 'Icon',
  min_players: 1,
  max_players: 1,
  current_count: 1,
  remaining_slots: 0,
  at_max: true,
};

const SAFE_BID = {
  max_safe_bid: 70000,
  base_price_obligations: 80000,
  remaining_budget: 150000,
};

describe('SaleWarnings', () => {
  it('renders nothing when no warning applies', () => {
    const html = renderToStaticMarkup(
      <SaleWarnings teamName="Alpha" price={20000} safeBid={SAFE_BID} categoryLimit={null} />
    );
    expect(html).toBe('');
  });

  it('renders nothing when the safe bid could not be computed', () => {
    const html = renderToStaticMarkup(
      <SaleWarnings teamName="Alpha" price={90000} safeBid={null} categoryLimit={null} />
    );
    expect(html).toBe('');
  });

  it('shows the category-max warning', () => {
    const html = renderToStaticMarkup(
      <SaleWarnings teamName="Alpha" price={20000} safeBid={SAFE_BID} categoryLimit={ICON_LIMIT} />
    );
    expect(html).toContain('Alpha already has 1 Icon player (max 1)');
    expect(html).toContain('role="alert"');
  });

  it('shows the safe-bid warning when the price exceeds it', () => {
    const html = renderToStaticMarkup(
      <SaleWarnings teamName="Alpha" price={90000} safeBid={SAFE_BID} categoryLimit={null} />
    );
    expect(html).toContain('Sale price ₹90,000 is above');
    expect(html).toContain("Alpha&#x27;s safe bid of ₹70,000");
  });

  it('shows both warnings together when both apply', () => {
    const html = renderToStaticMarkup(
      <SaleWarnings teamName="Alpha" price={90000} safeBid={SAFE_BID} categoryLimit={ICON_LIMIT} />
    );
    expect(html).toContain('already has 1 Icon player (max 1)');
    expect(html).toContain('Sale price ₹90,000 is above');
  });
});
