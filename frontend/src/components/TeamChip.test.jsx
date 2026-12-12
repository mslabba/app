import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import TeamChip from './TeamChip';

const TEAM = { id: 't-alpha', name: 'Alpha', remaining: 150000, color: '#2563eb' };

function renderChip(props = {}) {
  return renderToStaticMarkup(
    <TeamChip team={TEAM} selected={false} disabled={false} onSelect={() => {}} {...props} />
  );
}

describe('TeamChip', () => {
  it('shows the remaining purse and the safe bid next to it', () => {
    const html = renderChip({ safeBid: 70000 });
    expect(html).toContain('Alpha');
    expect(html).toContain('₹150,000');
    expect(html).toContain('Safe bid ₹70,000');
  });

  it('shows an em-dash when the safe bid could not be computed', () => {
    const html = renderChip({ safeBid: null });
    expect(html).toContain('Safe bid —');
  });

  it('shows a zero safe bid as a number, not an em-dash', () => {
    const html = renderChip({ safeBid: 0 });
    expect(html).toContain('Safe bid ₹0');
  });

  it('marks the tile when the team is at the maximum for the on-block category', () => {
    const html = renderChip({
      safeBid: 70000,
      categoryLimit: {
        category_id: 'cat-icon',
        category_name: 'Icon',
        min_players: 1,
        max_players: 1,
        current_count: 1,
        remaining_slots: 0,
        at_max: true,
      },
    });
    expect(html).toContain('Icon full');
  });

  it('shows no marker below the category maximum', () => {
    const html = renderChip({
      safeBid: 90000,
      categoryLimit: {
        category_id: 'cat-a',
        category_name: 'A',
        min_players: 4,
        max_players: 6,
        current_count: 2,
        remaining_slots: 4,
        at_max: false,
      },
    });
    expect(html).not.toContain('A full');
  });
});
