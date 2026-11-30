/**
 * Player-card PDF export (issue #92).
 *
 * Draws the SAME uploaded template the LED-wall card uses — dark navy
 * landscape 16:9 card, square photo frame with the serial above the
 * photo, category badge, big name, speciality, role pill,
 * four-stat row, base price — honouring the organiser's
 * `player_card_config`. The serial passed in must be the STORED
 * serial_number (issue #91), already formatted zero-padded to three
 * digits by the caller.
 *
 * The photo is fitted into its square WITHOUT stretching (contain):
 * it is scaled to fit inside the square, centred, on a navy filler
 * for whatever space is left. The current bid is NOT shown in the
 * export — it is a live auction value and does not belong on a
 * printed card.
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
const WHITE = [255, 255, 255];
const MUTED = [180, 190, 210];

/**
 * Grid for the export card on a portrait A4 page: two cards across,
 * as many rows as fit under the page header.
 *
 * The export card is 4:3 landscape — deliberately NOT the board's
 * 16:9. The board card is a wall display; the export card is a
 * printed card, and at 16:9 the full content (name + speciality +
 * role + stats + base price) is taller than the card, so the stats
 * row and the base price overlapped. 4:3 gives the content room
 * (6 cards per A4 page instead of 8).
 */
export function computePlayerCardPdfGrid(pageWidth, pageHeight, options = {}) {
  const margin = options.margin ?? 10;
  const gap = options.gap ?? 3;
  const marginTop = options.marginTop ?? 30;
  const cardsPerRow = 2;
  const cardWidth = (pageWidth - margin * 2 - (cardsPerRow - 1) * gap) / cardsPerRow;
  const cardHeight = (cardWidth * 3) / 4;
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
 * Draw one export card at (x, y) with the given width (height is
 * width * 3/4 — the export card is 4:3, not the board's 16:9).
 * `doc` is a jsPDF instance. `imageData` is a base64 data URL for
 * the player photo (or null for the initial placeholder).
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
  } = options;
  // NOTE: options.currentBid is accepted but intentionally ignored —
  // the export never shows the current bid (a live auction value).
  const cfg = normalizePlayerCardConfig(config);
  const height = (width * 3) / 4;
  const s = width / 93.5; // scale: 1 at the A4 2-across card width
  const pad = 4 * s;

  // Card face: dark navy
  doc.setFillColor(...NAVY);
  doc.roundedRect(x, y, width, height, 2, 2, 'F');
  doc.setDrawColor(...CYAN);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, width, height, 2, 2);

  const photoW = cfg.showPhoto ? width * 0.35 : 0;
  const cx = x + photoW + pad;
  const contentW = width - photoW - pad * 2;
  const contentRight = x + width - pad;

  // Photo: a square frame with a cyan border. The image is fitted
  // inside WITHOUT stretching (contain) — scaled to fit, centred, on
  // a navy filler for whatever space is left. The serial sits in a
  // cyan box above the photo, never overlapping it.
  // The serial + photo form one group, centred vertically in the
  // taller export card.
  const sqSide = photoW;
  const sqX = x;
  const serialH = cfg.showSerial && serial ? 6.5 * s + 2 * s : 0;
  const groupH = serialH + sqSide;
  const groupY = y + (height - groupH) / 2;
  const sqY = groupY + serialH;
  if (cfg.showPhoto) {
    // Frame: navy filler + cyan border
    doc.setFillColor(...NAVY_LIGHT);
    doc.roundedRect(sqX, sqY, sqSide, sqSide, 2, 2, 'F');
    doc.setDrawColor(...CYAN);
    doc.setLineWidth(0.3);
    doc.roundedRect(sqX, sqY, sqSide, sqSide, 2, 2);
    let drewPhoto = false;
    if (imageData) {
      try {
        const props = doc.getImageProperties(imageData);
        const inset = 1.5 * s;
        const avail = sqSide - inset * 2;
        const scale = Math.min(avail / props.width, avail / props.height);
        const dw = props.width * scale;
        const dh = props.height * scale;
        doc.addImage(
          imageData,
          'JPEG',
          sqX + (sqSide - dw) / 2,
          sqY + (sqSide - dh) / 2,
          dw,
          dh
        );
        drewPhoto = true;
      } catch (e) {
        // fall through to the placeholder
      }
    }
    if (!drewPhoto) {
      doc.setTextColor(...WHITE);
      doc.setFontSize(16 * s);
      doc.setFont(undefined, 'bold');
      doc.text(
        (player?.name || '?').charAt(0).toUpperCase(),
        sqX + sqSide / 2,
        sqY + sqSide / 2 + 2 * s,
        { align: 'center' }
      );
    }
    // Serial badge above the photo (at the top of the group),
    // centred on it — never overlapping the image.
    if (cfg.showSerial && serial) {
      doc.setFontSize(8.5 * s);
      doc.setFont(undefined, 'bold');
      const bw = doc.getTextWidth(serial) + 4 * s;
      const bh = 6.5 * s;
      const bx = sqX + (sqSide - bw) / 2;
      const by = groupY;
      doc.setFillColor(...CYAN);
      doc.roundedRect(bx, by, bw, bh, 1.2, 1.2, 'F');
      doc.setTextColor(...NAVY);
      doc.text(serial, bx + bw / 2, by + bh - 2 * s, { align: 'center' });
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

  // Category badge. The serial sits above the photo when the photo is
  // shown; it only falls back to this row when there is no photo.
  const serialInContent = cfg.showSerial && serial && !cfg.showPhoto;
  if (serialInContent || (cfg.showCategory && categoryName)) {
    const badgeH = 6.5 * s;
    let bx = cx;
    if (serialInContent) {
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

  // Speciality — shown under the name when the player has one
  const specialty = player?.specialty || player?.speciality || null;
  if (specialty) {
    doc.setTextColor(...CYAN);
    doc.setFontSize(7 * s);
    doc.setFont(undefined, 'bold');
    doc.text(String(specialty), cx, cy + 2.5 * s, { maxWidth: contentW });
    cy += 7 * s;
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

  // Prices: base price only. The current bid is a live auction value
  // and is never printed on a card.
  const base = cfg.showBasePrice ? priceText(player?.base_price) : null;
  if (base != null) {
    const rowH = 10.5 * s;
    const rowY = Math.min(cy, y + height - rowH - 2.5 * s);
    const px = cx;
    doc.setTextColor(...MUTED);
    doc.setFontSize(5.5 * s);
    doc.setFont(undefined, 'bold');
    doc.text('BASE PRICE', px, rowY + 3 * s);
    doc.setTextColor(...WHITE);
    doc.setFontSize(9.5 * s);
    doc.setFont(undefined, 'bold');
    doc.text(base, px, rowY + 7.5 * s);
  }
}
