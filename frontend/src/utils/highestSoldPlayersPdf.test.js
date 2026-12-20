/**
 * The real jspdf package cannot be imported under this repo's Jest
 * setup (see teamRosterPdf.test.js), so document tests use a
 * recording fake. The generated sample PDF covers the real renderer.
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
        'roundedRect', 'triangle', 'circle', 'line', 'text', 'addImage',
        'addPage', 'setPage', 'saveGraphicsState', 'restoreGraphicsState',
        'clip', 'discardPath',
      ].forEach((method) => {
        this[method] = record(method);
      });
    }

    getTextWidth(text) {
      return String(text).length * this.fontSize * 0.19;
    }
  }
  return { jsPDF: FakeJsPDF };
});

import {
  buildHighestSoldModel,
  buildHighestSoldPlayersDoc,
} from './highestSoldPlayersPdf';

const teams = [
  { id: 'figleaves', name: 'Figleaves', color: '#e11d2e' },
  { id: 'pitavo', name: 'Pitavo', color: '#2563eb' },
];
const categories = [{ id: 'icon', name: 'Icon', color: '#d9a420' }];
const event = { name: 'KGRA Fashion Premier League', date: '2026-12-10' };

const player = (overrides) => ({
  id: overrides.id,
  name: overrides.name || 'Player',
  status: 'sold',
  category_id: 'icon',
  position: 'All-rounder',
  base_price: 50000,
  sold_price: 100000,
  sold_to_team_id: 'figleaves',
  ...overrides,
});

const squad = (count) =>
  Array.from({ length: count }, (_, index) =>
    player({
      id: `p${index + 1}`,
      name: `Player ${index + 1}`,
      sold_price: 200000 - index * 5000,
      sold_to_team_id: index % 2 ? 'pitavo' : 'figleaves',
    })
  );

describe('buildHighestSoldModel', () => {
  it('shapes title, totals and shown entries for Top 10', () => {
    const model = buildHighestSoldModel(squad(15), teams, categories, event, 10);

    expect(model.title).toBe('Top 10 Highest Sold Players');
    expect(model.eventDate).toBe('10 Dec 2026');
    expect(model.totalSoldCount).toBe(15);
    expect(model.shownCount).toBe(10);
    expect(model.topPrice).toBe(200000);
    expect(model.totalShownValue).toBe(1775000);
    expect(model.teamsRepresented).toBe(2);
    expect(model.entries[0]).toMatchObject({
      rank: 1,
      name: 'Player 1',
      categoryName: 'Icon',
      teamName: 'Figleaves',
    });
  });

  it('supports All sold and empty auctions', () => {
    expect(
      buildHighestSoldModel(squad(3), teams, categories, event, 'all').title
    ).toBe('Highest Sold Players');

    const empty = buildHighestSoldModel([], teams, categories, event, 10);
    expect(empty.shownCount).toBe(0);
    expect(empty.topPrice).toBe(0);
    expect(empty.totalShownValue).toBe(0);
  });
});

describe('buildHighestSoldPlayersDoc', () => {
  it('fits Top 10 on one page with medal labels and final prices', () => {
    const doc = buildHighestSoldPlayersDoc(squad(15), teams, categories, event, {
      limit: 10,
      fonts: { regular: 'AAA', semibold: 'BBB', bold: 'CCC' },
      powerAuctionLogo: { data: 'PALOGO', format: 'PNG', width: 200, height: 200 },
      playerPhotos: {
        p1: { data: 'PHOTO1', format: 'JPEG' },
      },
      teamLogos: {
        figleaves: { data: 'TEAMLOGO', format: 'PNG', width: 200, height: 200 },
      },
    });

    expect(doc.internal.getNumberOfPages()).toBe(1);
    const texts = doc.calls.filter(([method]) => method === 'text').map(([, text]) => String(text));
    expect(texts).toContain('TOP 10 HIGHEST SOLD PLAYERS');
    expect(texts).toEqual(expect.arrayContaining(['GOLD', 'SILVER', 'BRONZE']));
    expect(texts).toContain('₹2,00,000');
    expect(texts).toContain('Figleaves');
    expect(texts).toContain('Powered by PowerAuction');

    const images = doc.calls.filter(([method]) => method === 'addImage');
    expect(images.some(([, data]) => data === 'PHOTO1')).toBe(true);
    expect(images.some(([, data]) => data === 'TEAMLOGO')).toBe(true);
    const paImages = images.filter(([, data]) => data === 'PALOGO');
    expect(paImages).toHaveLength(1);
    expect(paImages[0][4]).toBeGreaterThan(280); // footer only
  });

  it('flows All sold across pages and handles no sales', () => {
    const doc = buildHighestSoldPlayersDoc(squad(30), teams, categories, event, {
      limit: 'all',
    });
    expect(doc.internal.getNumberOfPages()).toBeGreaterThan(1);
    const texts = doc.calls.filter(([method]) => method === 'text').map(([, text]) => String(text));
    expect(texts.some((text) => text.includes('continued'))).toBe(true);
    expect(texts).toContain(`Page 1 of ${doc.internal.getNumberOfPages()}`);

    const empty = buildHighestSoldPlayersDoc([], teams, categories, event, {});
    const emptyTexts = empty.calls
      .filter(([method]) => method === 'text')
      .map(([, text]) => String(text));
    expect(emptyTexts).toContain('No players sold yet.');
    expect(emptyTexts.some((text) => text.startsWith('Rs. '))).toBe(true);
  });
});
