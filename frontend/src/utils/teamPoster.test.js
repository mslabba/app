/**
 * NOTE: the real `jspdf` package cannot be imported under this repo's
 * Jest setup (see playerCardPdf.test.js), so the doc tests run
 * against a recording fake with the methods buildTeamPosterDoc uses.
 * The canvas renderer is exercised against a recording fake 2D
 * context. The production paths are covered by `craco build` plus
 * the generated sample poster checked by hand.
 */
jest.mock('jspdf', () => {
  class FakeJsPDF {
    constructor() {
      this.calls = [];
      this.fontSize = 10;
      this.internal = {
        pageSize: { getWidth: () => 210, getHeight: () => 262.5 },
        getNumberOfPages: () => 1,
      };
      this.GState = class {
        constructor(opts) {
          this.opts = opts;
        }
      };
      const record = (method) => (...args) => {
        this.calls.push([method, ...args]);
        if (method === 'setFontSize') this.fontSize = args[0];
        return undefined;
      };
      [
        'addFileToVFS', 'addFont', 'setFont', 'setFontSize', 'setTextColor',
        'setFillColor', 'setDrawColor', 'setLineWidth', 'setGState', 'rect',
        'roundedRect', 'circle', 'line', 'text', 'addImage', 'addPage',
        'setPage', 'saveGraphicsState', 'restoreGraphicsState', 'clip',
        'discardPath',
      ].forEach((method) => {
        this[method] = record(method);
      });
    }

    getTextWidth(text) {
      return String(text).length * this.fontSize * 0.19;
    }

    splitTextToSize(text) {
      return [String(text)];
    }
  }
  return { jsPDF: FakeJsPDF };
});

import {
  buildTeamPosterModel,
  buildTeamPosterDoc,
  drawTeamPosterCanvas,
  posterLayout,
  posterGradientStops,
  POSTER_PAGE,
} from './teamPoster';

const team = { name: 'Figleaves', color: '#e11d2e', budget: 250000, max_squad_size: 15 };
const event = { name: 'KGRA League', date: '2026-12-10' };

const player = (overrides) => ({
  id: overrides.id,
  name: overrides.name || 'Player',
  serial_number: 1,
  category_id: 'a',
  base_price: 5000,
  sold_price: 10000,
  ...overrides,
});

const pricedCategories = [
  { id: 'b', name: 'Category B', color: '#2563eb', base_price: 5000 },
  { id: 'icon', name: 'Icon', color: '#d9a420', base_price: 50000 },
  { id: 'a', name: 'Category A', color: '#e11d2e', base_price: 20000 },
];

const squad = () => [
  player({ id: '1', name: 'Bee', category_id: 'b', base_price: 5000, sold_price: 9000, position: 'Bowler' }),
  player({ id: '2', name: 'Icon Star', category_id: 'icon', base_price: 50000, sold_price: 52000, is_captain: true, position: 'All-rounder' }),
  player({ id: '3', name: 'Regular A', category_id: 'a', base_price: 20000, sold_price: 31000, position: 'Batter' }),
  // Hand-set higher base price: listed before Regular A despite the
  // lower sold price (same ordering rule as the roster).
  player({ id: '4', name: 'Premium A', category_id: 'a', base_price: 25000, sold_price: 26000, position: 'Wicket-keeper' }),
];

describe('buildTeamPosterModel', () => {
  it('orders categories by base price descending, players by base price descending', () => {
    const model = buildTeamPosterModel(team, squad(), pricedCategories, event);
    expect(model.entries.map((e) => e.name)).toEqual([
      'Icon Star', 'Premium A', 'Regular A', 'Bee',
    ]);
    expect(model.entries.map((e) => e.categoryName)).toEqual([
      'Icon', 'Category A', 'Category A', 'Category B',
    ]);
    expect(model.hasCategories).toBe(true);
    expect(model.playerCount).toBe(4);
  });

  it('orders one flat list by base price when there are no categories', () => {
    const model = buildTeamPosterModel(team, [
      player({ id: '1', name: 'Cheap', category_id: null, base_price: 2000, sold_price: 90000 }),
      player({ id: '2', name: 'Pricey Base', category_id: null, base_price: 30000, sold_price: 31000 }),
      player({ id: '3', name: 'Mid', category_id: null, base_price: 10000, sold_price: 12000 }),
    ], [], event);
    expect(model.hasCategories).toBe(false);
    expect(model.entries.map((e) => e.name)).toEqual(['Pricey Base', 'Mid', 'Cheap']);
    expect(model.entries.every((e) => e.categoryName === '')).toBe(true);
  });

  it('carries no price or purse fields anywhere in the model', () => {
    const model = buildTeamPosterModel(team, squad(), pricedCategories, event);
    const banned = /price|budget|purse|remaining|spent|subtotal|amount/i;
    const scan = (value) => {
      if (Array.isArray(value)) return value.flatMap(scan);
      if (value && typeof value === 'object') {
        return Object.entries(value).flatMap(([key, v]) => [key, ...scan(v)]);
      }
      return [];
    };
    expect(scan(model).filter((key) => banned.test(key))).toEqual([]);
    // And no formatted money sneaks into string values either.
    expect(JSON.stringify(model)).not.toMatch(/₹|Rs\./);
  });

  it('marks the captain and icon players', () => {
    const model = buildTeamPosterModel(team, squad(), pricedCategories, event);
    const captain = model.entries.find((e) => e.isCaptain);
    expect(captain.name).toBe('Icon Star');
    expect(captain.isIcon).toBe(true);
    expect(model.entries.filter((e) => e.isCaptain)).toHaveLength(1);
    expect(model.entries.find((e) => e.name === 'Bee').role).toBe('Bowler');
  });

  it('keeps uncategorised players instead of dropping them', () => {
    const model = buildTeamPosterModel(team, [
      ...squad(),
      player({ id: '9', name: 'Stale Category', category_id: 'gone', base_price: 1000 }),
    ], pricedCategories, event);
    expect(model.entries.map((e) => e.name)).toContain('Stale Category');
    expect(model.entries[model.entries.length - 1].name).toBe('Stale Category');
  });

  it('formats the event date and survives an empty squad', () => {
    const model = buildTeamPosterModel(team, [], pricedCategories, event);
    expect(model.playerCount).toBe(0);
    expect(model.eventDate).toBe('10 Dec 2026');
    expect(model.teamName).toBe('Figleaves');
  });
});

describe('posterLayout', () => {
  it('fits 13-15 players in a 5x3 grid on one page', () => {
    [13, 14, 15].forEach((count) => {
      const layout = posterLayout(count);
      expect(layout.cols).toBe(5);
      expect(layout.rows).toBe(3);
    });
  });

  it('scales columns with squad size', () => {
    expect(posterLayout(6).cols).toBe(3);
    expect(posterLayout(11).cols).toBe(4);
    expect(posterLayout(20).cols).toBe(5);
    expect(posterLayout(25).cols).toBe(6);
    expect(posterLayout(25).rows).toBe(5);
  });

  it('keeps every cell inside the page and above the footer', () => {
    [1, 6, 11, 13, 15, 20, 25, 30].forEach((count) => {
      const layout = posterLayout(count);
      const last = count - 1;
      expect(layout.cellX(last) + layout.cellWidth).toBeLessThanOrEqual(
        POSTER_PAGE.width - layout.margin + 0.001
      );
      expect(layout.cellY(last) + layout.cellHeight).toBeLessThanOrEqual(
        layout.footerTop + 0.001
      );
      expect(layout.photoHeight).toBeGreaterThan(10);
      expect(layout.namePlateHeight).toBeGreaterThanOrEqual(10);
    });
  });
});

describe('posterGradientStops', () => {
  it('darkens a bright team colour so white text stays readable', () => {
    const stops = posterGradientStops([250, 204, 21]); // CSK yellow
    const luminance = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    stops.forEach((stop) => expect(luminance(stop)).toBeLessThan(0.62));
  });
});

describe('buildTeamPosterDoc', () => {
  const drawnText = (doc) =>
    doc.calls.filter(([method]) => method === 'text').map(([, text]) => String(text));

  it('draws names, captain badge and footer — and no money', () => {
    const doc = buildTeamPosterDoc(team, squad(), pricedCategories, event, {});
    const texts = drawnText(doc);
    expect(texts).toContain('FIGLEAVES');
    expect(texts).toContain('TEAM SQUAD');
    expect(texts).toContain('Icon Star');
    expect(texts).toContain('CAPTAIN');
    expect(texts).toContain('Powered by PowerAuction');
    const everything = texts.join(' ');
    expect(everything).not.toMatch(/₹|Rs\.|52,000|31,000|2,50,000/);
  });

  it('draws a photo when one is supplied, avatar initials otherwise', () => {
    const doc = buildTeamPosterDoc(team, squad(), pricedCategories, event, {
      playerPhotos: {
        2: { data: 'data:image/jpeg;base64,x', format: 'JPEG', width: 400, height: 500 },
      },
    });
    const images = doc.calls.filter(([method]) => method === 'addImage');
    expect(images).toHaveLength(1);
    // The other three players get initials avatars.
    const texts = drawnText(doc);
    expect(texts).toContain('PA'); // Premium A
    expect(texts).toContain('RA'); // Regular A
  });

  it('handles an empty squad without crashing', () => {
    const doc = buildTeamPosterDoc(team, [], pricedCategories, event, {});
    expect(drawnText(doc)).toContain('No players bought yet.');
  });
});

describe('drawTeamPosterCanvas', () => {
  const fakeCanvas = () => {
    const calls = [];
    const ctx = {
      calls,
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'alphabetic',
      save: () => calls.push(['save']),
      restore: () => calls.push(['restore']),
      scale: (...args) => calls.push(['scale', ...args]),
      beginPath: () => calls.push(['beginPath']),
      closePath: () => calls.push(['closePath']),
      moveTo: (...args) => calls.push(['moveTo', ...args]),
      lineTo: (...args) => calls.push(['lineTo', ...args]),
      arcTo: (...args) => calls.push(['arcTo', ...args]),
      arc: (...args) => calls.push(['arc', ...args]),
      clip: () => calls.push(['clip']),
      fill: () => calls.push(['fill']),
      stroke: () => calls.push(['stroke']),
      fillRect: (...args) => calls.push(['fillRect', ...args]),
      fillText: (...args) => calls.push(['fillText', ...args]),
      drawImage: (...args) => calls.push(['drawImage', ...args]),
      measureText: (text) => ({ width: String(text).length * 2 }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    return { width: 1600, height: 2000, getContext: () => ctx, ctx };
  };

  it('draws names and captain badge — and no money', () => {
    const canvas = fakeCanvas();
    const model = buildTeamPosterModel(team, squad(), pricedCategories, event);
    drawTeamPosterCanvas(canvas, model, {
      fontFamily: 'sans-serif',
      playerPhotos: { 2: { width: 400, height: 500 } },
    });
    const texts = canvas.ctx.calls
      .filter(([method]) => method === 'fillText')
      .map(([, text]) => String(text));
    expect(texts).toContain('FIGLEAVES');
    expect(texts).toContain('Icon Star');
    expect(texts).toContain('CAPTAIN');
    expect(texts).toContain('Powered by PowerAuction');
    expect(texts.join(' ')).not.toMatch(/₹|Rs\.|52,000/);
    // One photo drawn; the rest are initials avatars.
    expect(canvas.ctx.calls.filter(([m]) => m === 'drawImage')).toHaveLength(1);
    expect(texts).toContain('PA');
  });
});
