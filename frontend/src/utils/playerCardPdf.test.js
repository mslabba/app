import { computePlayerCardPdfGrid, drawPlayerCardOnPdf } from './playerCardPdf';
import { SAMPLE_CARD_PLAYER } from '../lib/playerCardConfig';

// NOTE: the real `jspdf` package cannot be imported under this repo's
// Jest setup (its node build pulls in untranspiled `.ts` from
// fast-png), so the draw tests run against a recording fake doc with
// the same methods `drawPlayerCardOnPdf` uses. The production PDF
// path is covered by the `craco build` (jsPDF bundles fine) and by
// hand-checking a real export after deploy.
function fakeDoc() {
  const calls = [];
  const record = (method) => (...args) => {
    calls.push([method, ...args]);
    return undefined;
  };
  return {
    calls,
    text: record('text'),
    roundedRect: record('roundedRect'),
    rect: record('rect'),
    line: record('line'),
    circle: record('circle'),
    addImage: record('addImage'),
    setFillColor: record('setFillColor'),
    setDrawColor: record('setDrawColor'),
    setLineWidth: record('setLineWidth'),
    setTextColor: record('setTextColor'),
    setFontSize: record('setFontSize'),
    setFont: record('setFont'),
    getTextWidth: (text) => String(text).length * 2,
    splitTextToSize: (text) => [String(text)],
    // Landscape 400x300 source: the contain-fit must keep that ratio.
    getImageProperties: () => ({ width: 400, height: 300 }),
  };
}

function drawnTexts(doc) {
  return doc.calls.filter(([m]) => m === 'text').map(([, text]) => String(text));
}

describe("computePlayerCardPdfGrid (issue #92)", () => {
  it("lays out landscape 16:9 cards, two across a portrait A4 page", () => {
    // A4 portrait in mm: 210 x 297.
    const grid = computePlayerCardPdfGrid(210, 297);
    expect(grid.cardsPerRow).toBe(2);
    expect(grid.cardWidth).toBeCloseTo((210 - 20 - 3) / 2, 5);
    expect(grid.cardHeight).toBeCloseTo((grid.cardWidth * 9) / 16, 5);
    expect(grid.cardWidth / grid.cardHeight).toBeCloseTo(16 / 9, 5);
    expect(grid.rowsPerPage).toBe(4);
    expect(grid.cardsPerRow * grid.rowsPerPage).toBe(8);
  });
});

describe("drawPlayerCardOnPdf (issue #92)", () => {
  const drawArgs = (overrides = {}) => ({
    x: 10,
    y: 30,
    width: 93.5,
    player: SAMPLE_CARD_PLAYER,
    serial: '027',
    categoryName: 'PLATINUM',
    leagueName: 'FASHION PREMIER LEAGUE',
    config: null,
    imageData: null,
    currentBid: 24000,
    ...overrides,
  });

  it("draws the template card: serial, name, stats and base price (no current bid)", () => {
    const doc = fakeDoc();
    drawPlayerCardOnPdf(doc, drawArgs());
    const texts = drawnTexts(doc);
    expect(texts).toContain('027');
    expect(texts).toContain('ARJUN NAIR');
    expect(texts).toContain('PLATINUM');
    expect(texts).toContain('ALL-ROUNDER');
    expect(texts).toContain('1,186');
    expect(texts).toContain('142.6');
    expect(texts).toContain('STRIKE RATE');
    expect(texts).toContain('\u20B910,000');
    // The export never prints the current bid (a live auction value).
    expect(texts).not.toContain('\u20B924,000');
    expect(texts).not.toContain('CURRENT BID');
    expect(texts).toContain('PowerAuction');
    // Card face drawn.
    expect(doc.calls.some(([m]) => m === 'roundedRect')).toBe(true);
    // The serial is drawn once (above the photo), not duplicated in the content.
    expect(texts.filter((t) => t === '027').length).toBe(1);
  });

  it("fits the photo into its square without stretching it", () => {
    const doc = fakeDoc();
    // A tiny 1x1 JPEG data URL: the fake getImageProperties above
    // supplies the 400x300 intrinsic size for the fit math.
    const imageData =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
    drawPlayerCardOnPdf(doc, drawArgs({ imageData }));
    const images = doc.calls.filter(([m]) => m === 'addImage');
    expect(images.length).toBe(1);
    // addImage(imageData, 'JPEG', x, y, w, h)
    const [, , , , , imgW, imgH] = images[0];
    // Contain: the 400x300 source keeps its 4:3 ratio inside the square.
    expect(imgW / imgH).toBeCloseTo(400 / 300, 5);
    // And it fits inside the square (photo column = 30% of the 93.5 card).
    expect(imgW).toBeLessThanOrEqual(93.5 * 0.3);
    expect(imgH).toBeLessThanOrEqual(93.5 * 0.3);
    // The serial sits above the photo, never overlapping it: its text
    // is higher (smaller y) than the image.
    const serialText = doc.calls.find(([m, t]) => m === 'text' && t === '027');
    expect(serialText[3]).toBeLessThan(images[0][4]);
  });

  it("shows the speciality under the name when the player has one", () => {
    const doc = fakeDoc();
    drawPlayerCardOnPdf(
      doc,
      drawArgs({
        player: { ...SAMPLE_CARD_PLAYER, specialty: 'Right-arm fast bowler' },
      })
    );
    expect(drawnTexts(doc)).toContain('Right-arm fast bowler');
  });

  it("draws nothing for fields the organiser switched off", () => {
    const doc = fakeDoc();
    const allOff = Object.fromEntries(
      [
        'showHeader',
        'showLeagueBadge',
        'showPhoto',
        'showSerial',
        'showCategory',
        'showName',
        'showRole',
        'showMatches',
        'showRuns',
        'showWickets',
        'showStrikeRate',
        'showBasePrice',
        'showCurrentBid',
      ].map((k) => [k, false])
    );
    drawPlayerCardOnPdf(doc, drawArgs({ config: allOff }));
    const texts = drawnTexts(doc);
    expect(texts).not.toContain('027');
    expect(texts).not.toContain('ARJUN NAIR');
    expect(texts).not.toContain('1,186');
    expect(texts).not.toContain('\u20B910,000');
    // The navy card face is still drawn.
    expect(doc.calls.some(([m]) => m === 'roundedRect')).toBe(true);
  });

  it("draws a card for a player with no stats and no serial", () => {
    const doc = fakeDoc();
    drawPlayerCardOnPdf(
      doc,
      drawArgs({
        player: { name: 'New Player', base_price: 5000, stats: null },
        serial: null,
        categoryName: null,
        currentBid: null,
      })
    );
    const texts = drawnTexts(doc);
    expect(texts).toContain('NEW PLAYER');
    expect(texts).not.toContain('027');
  });
});
