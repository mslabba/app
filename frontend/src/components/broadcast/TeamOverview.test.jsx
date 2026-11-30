import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import TeamOverview from './TeamOverview';

const SAMPLE_TEAMS = [
  {
    id: 'kochi',
    name: 'Kochi Strikers',
    logo_url: 'https://example.com/kochi.png',
    remaining: 750000,
    max_squad_size: 16,
    players_count: 11,
    slots_remaining: 4,
  },
  {
    id: 'calicut',
    name: 'Calicut Kings',
    remaining: 800000,
    max_squad_size: 16,
    players_count: 10,
  },
  {
    id: 'thrissur',
    name: 'Thrissur Titans',
    remaining: 675000,
    max_squad_size: null,
    players_count: 12,
  },
];

function renderOverview(props = {}) {
  return renderToStaticMarkup(
    <TeamOverview
      teams={SAMPLE_TEAMS}
      latestSale={{
        playerName: 'Shubhman Gill',
        teamName: 'Kochi Strikers',
        price: 250000,
      }}
      {...props}
    />
  );
}

describe('TeamOverview', () => {
  it('renders each team row with name, \u20B9 purse and slots left', () => {
    const html = renderOverview();
    expect(html).toContain('TEAM OVERVIEW');
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).toContain('\u20B97,50,000');
    expect(html).toContain('CALICUT KINGS');
    expect(html).toContain('\u20B98,00,000');
    expect(html).toContain('THRISSUR TITANS');
    expect(html).toContain('\u20B96,75,000');
    // Header row + the explicit slots_remaining on Kochi.
    expect(html).toContain('PURSE LEFT');
    expect(html).toContain('SLOTS LEFT');
  });

  it('prefers slots_remaining when it is a number', () => {
    const html = renderOverview();
    // Kochi: slots_remaining 4 wins over the computed 16 - 11 = 5.
    expect(html).toContain('>4<');
    expect(html).not.toContain('>5<');
  });

  it('computes slots left from max_squad_size - players_count when slots_remaining is absent', () => {
    const html = renderOverview();
    // Calicut: no slots_remaining, 16 - 10 = 6.
    expect(html).toContain('>6<');
  });

  it('shows \u2014 for slots when there is no squad cap', () => {
    const html = renderOverview();
    // Thrissur: max_squad_size null, so no slot count.
    expect(html).toContain('>\u2014<');
  });

  it('renders the latest-sale ticker when latestSale is present', () => {
    const html = renderOverview();
    expect(html).toContain('LATEST SALE');
    expect(html).toContain('SHUBHMAN GILL');
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).toContain('\u20B92,50,000');
    // Player, team and price separated by bullets.
    expect(html).toContain('\u2022');
  });

  it('renders no ticker when latestSale is null', () => {
    const html = renderOverview({ latestSale: null });
    expect(html).not.toContain('LATEST SALE');
    expect(html).not.toContain('SHUBHMAN GILL');
    expect(html).not.toContain('\u20B92,50,000');
    // The table itself still shows.
    expect(html).toContain('KOCHI STRIKERS');
  });

  it('shows the team logo img when logo_url is present, shield fallback otherwise', () => {
    const html = renderOverview();
    expect(html).toContain('https://example.com/kochi.png');
    // Calicut and Thrissur have no logo_url: no img for them, and the
    // shield fallback SVG (same path as PlayerCard) renders instead.
    expect((html.match(/<img/g) || []).length).toBe(1);
    expect(html).toContain('M12 2.5 20 5.5v6c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10v-6l8-3Z');
  });

  it('fills its parent as a full-height flex column', () => {
    const html = renderOverview();
    expect(html).toContain('h-full w-full');
    expect(html).toContain('flex-col');
  });
});
