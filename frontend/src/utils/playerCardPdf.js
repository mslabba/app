/**
 * Player-card PDF export (issue #92).
 *
 * Draws the SAME uploaded template the LED-wall card uses — dark navy
 * landscape 16:9 card, cyan serial box + category badge, big name,
 * role pill, four-stat row, base price / current bid in a blue box —
 * honouring the organiser's `player_card_config`. The serial passed
 * in must be the STORED serial_number (issue #91), already formatted
 * zero-padded to three digits by the caller.
 *
 * Prices render in rupees (₹) — the app stores base/current prices
 * in rupees, where the template mock shows "PTS".
 */

// Relative import (not `@/…`): this module is covered by Jest tests,
// and the repo's Jest config does not map the `@/` webpack alias
// (existing `@/` imports in tested files are mocked in their tests).
import { extractCardStats, normalizePlayerCardConfig } from '../lib/playerCardConfig';

const NAVY = [4, 11, 38];
const NAVY_LIGHT = [10, 30, 78];
const CYAN = [34, 211, 238];
const BLUE = [37, 99, 235];
const WHITE = [255, 255, 255];
const MUTED = [180, 190, 210];

/**
 * Grid for landscape 16:9 cards on a portrait A4 page: two cards
 * across, as many rows as fit under the page header.
 */
export function computePlayerCardPdfGrid(pageWidth, pageHeight, options = {}) {
  const margin = options.margin ?? 10;
  const gap = options.gap ?? 3;
  const marginTop = options.marginTop ?? 30;
  const cardsPerRow = 2;
  const cardWidth = (pageWidth - margin * 2 - (cardsPerRow - 1) * gap) / cardsPerRow;
  const cardHeight = (cardWidth * 9) / 16;
  const rowsPerPage = Math.max(
    1,
    Math.floor((pageHeight - marginTop - margin + gap) / (cardHeight + gap))
  );
  return { cardsPerRow, rowsPerPage, gap, margin, marginTop, cardWidth, cardHeight };
}

function fitFontSize(doc, text, maxWidth, maxSize, minSize) {
  let size = maxSize;
  doc.setFontSize(size);
  while (size > minSize && doc.getTextWidth(text) > maxWidth) {
    size -= 0.5;
    doc.setFontSize(size);
  }
  return size;
}

function priceText(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return `\u20B9${Number(amount).toLocaleString('en-IN')}`;
}

/**
 * Draw one template card at (x, y) with the given width (height is
 * width * 9/16). `doc` is a jsPDF instance. `imageData` is a base64
 * data URL for the player photo (or null for the initial placeholder).
 */
export function drawPlayerCardOnPdf(doc, options) {
  const {
    x,
    y,
    width,
    player,
    serial,
    categoryName,
    leagueName,
    config,
    imageData,
    currentBid,
  } = options;
  const cfg = normalizePlayerCardConfig(config);
  const height = (width * 9) / 16;
  const s = width / 93.5; // scale: 1 at the A4 2-across card width
  const pad = 4 * s;

  // Card face: dark navy
  doc.setFillColor(...NAVY);
  doc.roundedRect(x, y, width, height, 2, 2, 'F');
  doc.setDrawColor(...CYAN);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, width, height, 2, 2);

  const photoW = cfg.showPhoto ? width * 0.3 : 0;
  const cx = x + photoW + pad;
  const contentW = width - photoW - pad * 2;
  const contentRight = x + width - pad;

  // Photo (left column) or initial placeholder
  if (cfg.showPhoto) {
    if (imageData) {
      try {
        doc.addImage(imageData, 'JPEG', x, y, photoW, height);
      } catch (e) {
        // fall through to the placeholder
      }
    }
    if (!imageData) {
      doc.setFillColor(...NAVY_LIGHT);
      doc.rect(x, y, photoW, height, 'F');
      doc.setTextColor(...WHITE);
      doc.setFontSize(16 * s);
      doc.setFont(undefined, 'bold');
      doc.text(
        (player?.name || '?').charAt(0).toUpperCase(),
        x + photoW / 2,
        y + height / 2 + 2 * s,
        { align: 'center' }
      );
    }
  }

  let cy = y + 3.5 * s;

  // Header: PowerAuction left, league badge right
  if (cfg.showHeader || cfg.showLeagueBadge) {
    if (cfg.showHeader) {
      doc.setTextColor(...WHITE);
      doc.setFontSize(7.5 * s);
      doc.setFont(undefined, 'bold');
      doc.text('PowerAuction', cx, cy + 2 * s);
    }
    if (cfg.showLeagueBadge && leagueName) {
      doc.setTextColor(...MUTED);
      doc.setFontSize(6 * s);
      doc.setFont(undefined, 'bold');
      const label = doc.splitTextToSize(String(leagueName).toUpperCase(), contentW * 0.55)[0] || '';
      doc.text(label, contentRight, cy + 2 * s, { align: 'right' });
    }
    cy += 6 * s;
  }

  // Serial (cyan box) + category badge
  if ((cfg.showSerial && serial) || (cfg.showCategory && categoryName)) {
    const badgeH = 6.5 * s;
    let bx = cx;
    if (cfg.showSerial && serial) {
      doc.setFontSize(8.5 * s);
      doc.setFont(undefined, 'bold');
      const w = doc.getTextWidth(serial) + 4 * s;
      doc.setFillColor(...CYAN);
      doc.roundedRect(bx, cy, w, badgeH, 1.2, 1.2, 'F');
      doc.setTextColor(...NAVY);
      doc.text(serial, bx + w / 2, cy + badgeH - 2 * s, { align: 'center' });
      bx += w + 2 * s;
    }
    if (cfg.showCategory && categoryName) {
      doc.setFontSize(6.5 * s);
      doc.setFont(undefined, 'bold');
      const label = String(categoryName).toUpperCase();
      const w = Math.min(doc.getTextWidth(label) + 4 * s, contentRight - bx);
      if (w > 4 * s) {
        doc.setDrawColor(...WHITE);
        doc.setLineWidth(0.3);
        doc.roundedRect(bx, cy, w, badgeH, 1.2, 1.2);
        doc.setTextColor(...WHITE);
        doc.text(label, bx + w / 2, cy + badgeH - 2 * s, {
          align: 'center',
          maxWidth: w - 2 * s,
        });
      }
    }
    cy += badgeH + 2.5 * s;
  }

  // Name
  if (cfg.showName && player?.name) {
    doc.setTextColor(...WHITE);
    doc.setFont(undefined, 'bold');
    const size = fitFontSize(doc, String(player.name).toUpperCase(), contentW, 13 * s, 7 * s);
    doc.text(String(player.name).toUpperCase(), cx, cy + size * 0.35, {
      maxWidth: contentW,
    });
    cy += size * 0.45 + 2.5 * s;
  }

  // Role pill
  if (cfg.showRole && player?.position) {
    doc.setFontSize(6.5 * s);
    doc.setFont(undefined, 'bold');
    const label = String(player.position).toUpperCase();
    const w = Math.min(doc.getTextWidth(label) + 5 * s, contentW);
    doc.setDrawColor(125, 211, 252);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, cy, w, 5.5 * s, 2.5, 2.5);
    doc.setTextColor(...WHITE);
    doc.text(label, cx + w / 2, cy + 3.8 * s, { align: 'center', maxWidth: w - 2 * s });
    cy += 5.5 * s + 2.5 * s;
  }

  // Stats row
  const stats = extractCardStats(player, cfg);
  if (stats.length > 0) {
    const rowH = 11 * s;
    doc.setDrawColor(...CYAN);
    doc.setLineWidth(0.4);
    doc.line(cx, cy, contentRight, cy);
    doc.line(cx, cy + rowH, contentRight, cy + rowH);
    const colW = contentW / stats.length;
    stats.forEach((stat, idx) => {
      const midX = cx + colW * (idx + 0.5);
      if (idx > 0) {
        doc.setDrawColor(...CYAN);
        doc.setLineWidth(0.2);
        doc.line(cx + colW * idx, cy + 1.5 * s, cx + colW * idx, cy + rowH - 1.5 * s);
      }
      doc.setTextColor(...WHITE);
      doc.setFontSize(9 * s);
      doc.setFont(undefined, 'bold');
      doc.text(stat.value, midX, cy + 5 * s, { align: 'center' });
      doc.setTextColor(...CYAN);
      doc.setFontSize(5 * s);
      doc.setFont(undefined, 'bold');
      doc.text(stat.label, midX, cy + 8.5 * s, { align: 'center' });
    });
    cy += rowH + 2.5 * s;
  }

  // Prices: base price | current bid (blue box)
  const base = cfg.showBasePrice ? priceText(player?.base_price) : null;
  const bid = cfg.showCurrentBid ? priceText(currentBid) : null;
  if (base != null || bid != null) {
    const rowH = 10.5 * s;
    const rowY = Math.min(cy, y + height - rowH - 2.5 * s);
    let px = cx;
    if (base != null) {
      doc.setTextColor(...MUTED);
      doc.setFontSize(5.5 * s);
      doc.setFont(undefined, 'bold');
      doc.text('BASE PRICE', px, rowY + 3 * s);
      doc.setTextColor(...WHITE);
      doc.setFontSize(9.5 * s);
      doc.setFont(undefined, 'bold');
      doc.text(base, px, rowY + 7.5 * s);
      px += Math.max(doc.getTextWidth(base), doc.getTextWidth('BASE PRICE')) + 6 * s;
    }
    if (bid != null) {
      const bidW = contentRight - px;
      if (bidW > 10 * s) {
        doc.setFillColor(...BLUE);
        doc.roundedRect(px, rowY, bidW, rowH, 1, 1, 'F');
        doc.setTextColor(...WHITE);
        doc.setFontSize(5.5 * s);
        doc.setFont(undefined, 'bold');
        doc.text('CURRENT BID', px + 2.5 * s, rowY + 3 * s);
        doc.setFontSize(9.5 * s);
        doc.text(bid, px + 2.5 * s, rowY + 7.5 * s);
      }
    }
  }
}
