import {
  countHighestSoldPlayers,
  highestSoldLimitLabel,
  normalizeHighestSoldLimit,
  rankHighestSoldPlayers,
} from './highestSoldPlayers';

const teams = [
  { id: 'figleaves', name: 'Figleaves', logo_url: 'figleaves.png', color: '#e11d2e' },
  { id: 'pitavo', name: 'Pitavo', logo_url: 'pitavo.png', color: '#2563eb' },
];

const categories = [
  { id: 'icon', name: 'Icon', color: '#d9a420' },
  { id: 'a', name: 'Category A', color: '#e11d2e' },
];

const player = (overrides) => ({
  id: overrides.id,
  name: overrides.name || 'Player',
  status: 'sold',
  category_id: 'a',
  base_price: 10000,
  sold_price: 20000,
  sold_to_team_id: 'figleaves',
  ...overrides,
});

describe('rankHighestSoldPlayers', () => {
  it('ranks by final price and resolves photo, category and team', () => {
    const ranked = rankHighestSoldPlayers(
      [
        player({ id: '2', name: 'Second', sold_price: 75000, sold_to_team_id: 'pitavo' }),
        player({
          id: '1',
          name: 'First',
          category_id: 'icon',
          position: 'All-rounder',
          photo_url: 'first.jpg',
          sold_price: 125000,
        }),
        player({ id: '3', name: 'Third', sold_price: 50000 }),
      ],
      teams,
      categories,
      10
    );

    expect(ranked.map((entry) => [entry.rank, entry.name, entry.finalPrice])).toEqual([
      [1, 'First', 125000],
      [2, 'Second', 75000],
      [3, 'Third', 50000],
    ]);
    expect(ranked[0]).toMatchObject({
      photoUrl: 'first.jpg',
      categoryName: 'Icon',
      role: 'All-rounder',
      teamName: 'Figleaves',
      teamLogoUrl: 'figleaves.png',
    });
    expect(ranked[1].teamName).toBe('Pitavo');
  });

  it('shares ranks for ties and orders tied players deterministically', () => {
    const ranked = rankHighestSoldPlayers(
      [
        player({ id: '4', name: 'Fourth', sold_price: 60000 }),
        player({ id: '3', name: 'Zulu', base_price: 20000, sold_price: 80000 }),
        player({ id: '2', name: 'Alpha', base_price: 30000, sold_price: 80000 }),
        player({ id: '1', name: 'Winner', sold_price: 100000 }),
      ],
      teams,
      categories,
      'all'
    );

    expect(ranked.map((entry) => [entry.position, entry.rank, entry.name])).toEqual([
      [1, 1, 'Winner'],
      [2, 2, 'Alpha'],
      [3, 2, 'Zulu'],
      [4, 4, 'Fourth'],
    ]);
  });

  it('excludes unsold, available and priceless records', () => {
    const players = [
      player({ id: 'sold', name: 'Sold', sold_price: 90000 }),
      player({ id: 'unsold', name: 'Unsold', status: 'unsold', sold_price: 999999 }),
      player({ id: 'available', name: 'Available', status: 'available', sold_price: 888888 }),
      player({ id: 'zero', name: 'Zero', sold_price: 0 }),
      player({ id: 'missing', name: 'Missing', sold_price: null }),
      // Older payload without status: sale is still identifiable.
      player({ id: 'legacy', name: 'Legacy', status: undefined, sold_price: 70000 }),
      // No status and no buying team: do not infer a sale.
      player({
        id: 'unknown',
        name: 'Unknown',
        status: undefined,
        sold_price: 777777,
        sold_to_team_id: null,
      }),
    ];

    expect(rankHighestSoldPlayers(players, teams, categories, 'all').map((p) => p.name)).toEqual([
      'Sold',
      'Legacy',
    ]);
    expect(countHighestSoldPlayers(players)).toBe(2);
  });

  it('slices Top 10, Top 20 and All sold', () => {
    const players = Array.from({ length: 25 }, (_, index) =>
      player({
        id: `p${index + 1}`,
        name: `Player ${index + 1}`,
        sold_price: 100000 - index * 1000,
      })
    );

    expect(rankHighestSoldPlayers(players, teams, categories, 10)).toHaveLength(10);
    expect(rankHighestSoldPlayers(players, teams, categories, '20')).toHaveLength(20);
    expect(rankHighestSoldPlayers(players, teams, categories, 'all')).toHaveLength(25);
    expect(rankHighestSoldPlayers(players, teams, categories, 'bad')).toHaveLength(10);
  });

  it('normalizes limits and labels', () => {
    expect(normalizeHighestSoldLimit(undefined)).toBe(10);
    expect(normalizeHighestSoldLimit(0)).toBe(10);
    expect(normalizeHighestSoldLimit('all')).toBe('all');
    expect(highestSoldLimitLabel(10, 7)).toBe('Top 7');
    expect(highestSoldLimitLabel('all', 25)).toBe('All 25 sold');
  });
});
