/**
 * NOTE: the real `jspdf` package cannot be imported under this repo's
 * Jest setup (see playerCardPdf.test.js), so the doc tests run
 * against a recording fake with the methods buildTeamRosterDoc uses.
 * The production path is covered by `craco build` plus the generated
 * sample PDF checked by hand.
 */
jest.mock('jspdf', () => {
  class FakeJsPDF {
    constructor() {
      this.calls = [];
      this.pages = 1;
      this.fontSize = 10;
      this.internal = {
        pageSize: { getWidth: () => 210, getHeight: () => 297 },
        getNumberOfPages: () => this.pages,
      };
      this.GState = class {
        constructor(opts) {
          this.opts = opts;
        }
      };
      const record = (method) => (...args) => {
        this.calls.push([method, ...args]);
        if (method === 'addPage') this.pages += 1;
        if (method === 'setFontSize') this.fontSize = args[0];
        return undefined;
      };
      [
        'addFileToVFS', 'addFont', 'setFont', 'setFontSize', 'setTextColor',
        'setFillColor', 'setDrawColor', 'setLineWidth', 'setGState', 'rect',
        'roundedRect', 'triangle', 'line', 'text', 'addImage', 'addPage',
        'setPage', 'saveGraphicsState', 'restoreGraphicsState', 'clip',
        'discardPath',
      ].forEach((method) => {
        this[method] = record(method);
      });
    }

    getTextWidth(text) {
      return String(text).length * this.fontSize * 0.19;
    }

    splitTextToSize(text, maxWidth) {
      const charsPerLine = Math.max(8, Math.floor(maxWidth / 1.6));
      const lines = [];
      let rest = String(text);
      while (rest.length > charsPerLine) {
        lines.push(rest.slice(0, charsPerLine));
        rest = rest.slice(charsPerLine);
      }
      lines.push(rest);
      return lines;
    }
  }
  return { jsPDF: FakeJsPDF };
});

import { buildRosterModel, buildTeamRosterDoc, formatINR } from './teamRosterPdf';

const categories = [
  { id: 'icon', name: 'Icon', color: '#d9a420' },
  { id: 'a', name: 'Category A', color: '#e11d2e' },
  { id: 'b', name: 'Category B', color: '#2563eb' },
];

const player = (overrides) => ({
  id: overrides.id,
  name: overrides.name || 'Player',
  serial_number: 1,
  category_id: 'a',
  base_price: 5000,
  sold_price: 10000,
  ...overrides,
});

describe('formatINR', () => {
  it('groups in Indian lakh style', () => {
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(999)).toBe('₹999');
    expect(formatINR(1000)).toBe('₹1,000');
    expect(formatINR(125000)).toBe('₹1,25,000');
    expect(formatINR(250000)).toBe('₹2,50,000');
    expect(formatINR(10000000)).toBe('₹1,00,00,000');
    expect(formatINR(12345678)).toBe('₹1,23,45,678');
  });

  it('handles negatives, paise and the fallback symbol', () => {
    expect(formatINR(-5000)).toBe('-₹5,000');
    expect(formatINR(1234.5)).toBe('₹1,234.50');
    expect(formatINR(125000, 'Rs. ')).toBe('Rs. 1,25,000');
    expect(formatINR(undefined)).toBe('₹0');
  });
});

describe('buildRosterModel', () => {
  const team = { name: 'Figleaves', color: '#e11d2e', budget: 250000, max_squad_size: 15 };
  const event = {
    name: 'KGRA League',
    date: '10 Dec 2026',
    registration_form_config: {
      fields: [
        { key: 'batting_style', label: 'Batting style', type: 'text' },
        { key: 'jersey_size', label: 'Jersey size', type: 'text' },
      ],
    },
  };

  it('orders categories by base price descending, players by base price descending', () => {
    // Configured out of price order on purpose: B, Icon, A.
    const pricedCategories = [
      { id: 'b', name: 'Category B', color: '#2563eb', base_price: 5000 },
      { id: 'icon', name: 'Icon', color: '#d9a420', base_price: 50000 },
      { id: 'a', name: 'Category A', color: '#e11d2e', base_price: 20000 },
    ];
    const model = buildRosterModel(team, [
      player({ id: '1', name: 'Bee', category_id: 'b', base_price: 5000, sold_price: 9000 }),
      player({ id: '2', name: 'Icon Star', category_id: 'icon', base_price: 50000, sold_price: 52000, is_captain: true }),
      player({ id: '3', name: 'Regular A', category_id: 'a', base_price: 20000, sold_price: 31000 }),
      // Hand-set higher base price: listed before Regular A despite
      // the lower sold price.
      player({ id: '4', name: 'Premium A', category_id: 'a', base_price: 25000, sold_price: 26000 }),
    ], pricedCategories, event);

    expect(model.hasCategories).toBe(true);
    expect(model.groups.map((g) => g.category.name)).toEqual(['Icon', 'Category A', 'Category B']);
    expect(model.groups.map((g) => g.basePrice)).toEqual([50000, 25000, 5000]);
    expect(model.groups[1].players.map((p) => p.name)).toEqual(['Premium A', 'Regular A']);
    expect(model.groups[1].subtotal).toBe(57000);
    expect(model.totalSpent).toBe(118000);
    expect(model.remaining).toBe(132000); // budget - spent fallback
    expect(model.topPrice).toBe(52000);
    expect(model.groups[0].players[0].isIcon).toBe(true);
    expect(model.groups[0].players[0].isCaptain).toBe(true);
  });

  it('ranks a category by its priciest player when player base prices differ', () => {
    const model = buildRosterModel(team, [
      player({ id: '1', name: 'Icon Star', category_id: 'icon', base_price: 50000, sold_price: 52000 }),
      // Category A configured at ₹10,000 but one player hand-set to
      // ₹60,000 — the category outranks Icon.
      player({ id: '2', name: 'Hand-set A', category_id: 'a', base_price: 60000, sold_price: 61000 }),
      player({ id: '3', name: 'Regular A', category_id: 'a', base_price: 10000, sold_price: 12000 }),
    ], [
      { id: 'icon', name: 'Icon', color: '#d9a420', base_price: 50000 },
      { id: 'a', name: 'Category A', color: '#e11d2e', base_price: 10000 },
    ], event);

    expect(model.groups.map((g) => g.category.name)).toEqual(['Category A', 'Icon']);
    expect(model.groups[0].basePrice).toBe(60000);
  });

  it('keeps configured order between categories with equal base prices', () => {
    const model = buildRosterModel(team, [
      player({ id: '1', name: 'Bee', category_id: 'b', base_price: 5000 }),
      player({ id: '2', name: 'Ay', category_id: 'a', base_price: 5000 }),
    ], categories, event); // no configured base prices, equal player bases

    expect(model.groups.map((g) => g.category.name)).toEqual(['Category A', 'Category B']);
  });

  it('no categories: one flat list by player base price, sold price as tiebreak', () => {
    const model = buildRosterModel(team, [
      player({ id: '1', name: 'Cheap', category_id: null, base_price: 5000, sold_price: 40000 }),
      player({ id: '2', name: 'Dear Low Sold', category_id: null, base_price: 30000, sold_price: 31000 }),
      player({ id: '3', name: 'Dear High Sold', category_id: null, base_price: 30000, sold_price: 45000 }),
      player({ id: '4', name: 'Mid', category_id: null, base_price: 10000, sold_price: 10000 }),
    ], [], event);

    expect(model.hasCategories).toBe(false);
    expect(model.groups).toHaveLength(1);
    expect(model.groups[0].players.map((p) => p.name)).toEqual([
      'Dear High Sold',
      'Dear Low Sold',
      'Mid',
      'Cheap',
    ]);
  });

  it('keeps players whose category is missing or unknown (old export dropped them)', () => {
    const model = buildRosterModel(team, [
      // Highest base price in the squad, but uncategorised stays last.
      player({ id: '1', name: 'No Category', category_id: null, base_price: 99000 }),
      player({ id: '2', name: 'Stale Category', category_id: 'deleted-id' }),
      player({ id: '3', name: 'Named Category', category_id: null, registration_category: 'Category B' }),
    ], categories, event);

    expect(model.playerCount).toBe(3);
    const names = model.groups.flatMap((g) => g.players.map((p) => p.name));
    expect(names).toEqual(expect.arrayContaining(['No Category', 'Stale Category', 'Named Category']));
    expect(model.groups[model.groups.length - 1].category.name).toBe('Uncategorised');
  });

  it('includes custom registration fields with labels, skipping blanks and data URIs', () => {
    const model = buildRosterModel(team, [
      player({
        id: '1',
        extra_fields: {
          jersey_size: 'L',
          batting_style: 'Right-hand bat',
          empty_field: '',
          photo_blob: 'data:image/jpeg;base64,AAAA',
        },
      }),
    ], categories, event);

    expect(model.groups[0].players[0].customFields).toEqual([
      { label: 'Batting style', value: 'Right-hand bat' },
      { label: 'Jersey size', value: 'L' },
    ]);
  });

  it('formats serials and respects team.remaining when present', () => {
    const model = buildRosterModel(
      { ...team, remaining: 32750 },
      [player({ id: '1', serial_number: 7 }), player({ id: '2', serial_number: null })],
      categories,
      event
    );
    expect(model.remaining).toBe(32750);
    expect(model.groups[0].players.map((p) => p.serial)).toEqual(['007', null]);
  });
});

describe('buildTeamRosterDoc', () => {
  const team = { name: 'Figleaves', budget: 250000, remaining: 32750, max_squad_size: 15 };
  const event = { name: 'KGRA League', date: '10 Dec 2026' };
  const squad = (n) =>
    Array.from({ length: n }, (_, i) =>
      player({
        id: `p${i}`,
        name: `Player ${i + 1}`,
        serial_number: i + 1,
        category_id: i % 2 ? 'b' : 'a',
        position: 'All-rounder',
        age: 25,
        contact_number: '+91 90000 00000',
        sold_price: 30000 - i * 500,
      })
    );

  it('fits a 13-player squad on one page', () => {
    const doc = buildTeamRosterDoc(team, squad(13), categories, event, {});
    expect(doc.internal.getNumberOfPages()).toBe(1);
  });

  it('flows a 30-player squad onto a second page with page numbers', () => {
    const doc = buildTeamRosterDoc(team, squad(30), categories, event, {});
    expect(doc.internal.getNumberOfPages()).toBeGreaterThan(1);
    const texts = doc.calls.filter(([m]) => m === 'text').map(([, t]) => t);
    expect(texts).toContain(`Page 1 of ${doc.internal.getNumberOfPages()}`);
    expect(texts.some((t) => String(t).includes('continued'))).toBe(true);
  });

  it('registers embedded fonts and prints ₹ amounts when fonts are provided', () => {
    const doc = buildTeamRosterDoc(team, squad(3), categories, event, {
      fonts: { regular: 'AAA', semibold: 'BBB', bold: 'CCC' },
    });
    const fontCalls = doc.calls.filter(([m]) => m === 'addFont').map(([, , family, style]) => `${family}:${style}`);
    expect(fontCalls).toEqual([
      'PlusJakartaSans:normal',
      'PlusJakartaSans:semibold',
      'PlusJakartaSans:bold',
    ]);
    const texts = doc.calls.filter(([m]) => m === 'text').map(([, t]) => String(t));
    expect(texts).toContain('FIGLEAVES');
    expect(texts.some((t) => t.startsWith('₹'))).toBe(true);
  });

  it('falls back to Rs. without fonts and handles an empty squad', () => {
    const doc = buildTeamRosterDoc(team, [], categories, event, {});
    const texts = doc.calls.filter(([m]) => m === 'text').map(([, t]) => String(t));
    expect(texts).toContain('No players bought yet.');
    expect(texts.some((t) => t.startsWith('Rs. '))).toBe(true);
    expect(doc.internal.getNumberOfPages()).toBe(1);
  });

  it('leads the header with the team logo beside the team name; PowerAuction last in the footer', () => {
    const doc = buildTeamRosterDoc(team, squad(3), categories, event, {
      teamLogo: { data: 'TEAMLOGO', format: 'PNG', width: 200, height: 200 },
      eventLogo: { data: 'EVENTLOGO', format: 'PNG', width: 200, height: 200 },
      powerAuctionLogo: { data: 'PALOGO', format: 'PNG', width: 200, height: 200 },
    });
    const images = doc.calls.filter(([m]) => m === 'addImage');
    // Team logo in the header band, at the left beside the team name.
    const teamImages = images.filter(([, data]) => data === 'TEAMLOGO');
    expect(teamImages.length).toBeGreaterThan(0);
    expect(teamImages[0][3]).toBeGreaterThanOrEqual(12); // x = margin (+ tile padding)
    expect(teamImages[0][3]).toBeLessThan(20);
    expect(teamImages[0][4]).toBeLessThan(34); // y inside the header band
    // PowerAuction logo only in the footer, never in the header.
    const paImages = images.filter(([, data]) => data === 'PALOGO');
    expect(paImages.length).toBeGreaterThan(0);
    paImages.forEach(([, , , , y]) => expect(y).toBeGreaterThan(280));

    const texts = doc.calls.filter(([m]) => m === 'text').map(([, t]) => String(t));
    expect(texts).toContain('TEAM ROSTER');
    expect(texts.some((t) => t.startsWith('POWERACTION'))).toBe(false);
    expect(texts).toContain('Powered by PowerAuction');
    expect(texts).toContain('FIGLEAVES');
  });

  it('draws an initials avatar beside the team name when the team has no logo', () => {
    const doc = buildTeamRosterDoc(
      { ...team, name: 'Figleaves United' },
      squad(3),
      categories,
      event,
      {}
    );
    const headerTexts = doc.calls
      .filter(([m]) => m === 'text')
      .filter(([, , , y]) => y < 34)
      .map(([, t]) => String(t));
    expect(headerTexts).toContain('FU');
    expect(headerTexts).toContain('FIGLEAVES UNITED');
  });

  it('renders one flat list with no group band when there are no categories', () => {
    const doc = buildTeamRosterDoc(team, [
      player({ id: '1', name: 'Cheap', category_id: null, base_price: 5000, sold_price: 40000 }),
      player({ id: '2', name: 'Dearest', category_id: null, base_price: 30000, sold_price: 31000 }),
      player({ id: '3', name: 'Mid', category_id: null, base_price: 10000, sold_price: 10000 }),
    ], [], event, {});
    const texts = doc.calls.filter(([m]) => m === 'text').map(([, t]) => String(t));
    expect(texts.some((t) => t.includes('UNCATEGORISED'))).toBe(false);
    const order = ['Dearest', 'Mid', 'Cheap'].map((name) => texts.indexOf(name));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });
});
