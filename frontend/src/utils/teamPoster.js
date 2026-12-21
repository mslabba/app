/**
 * Team poster export — shareable squad poster (21 Dec 2026).
 *
 * The detailed roster PDF (teamRosterPdf.js) lists every detail for
 * the captains right after the auction. This is the separate,
 * beautiful one for the team itself: photos and names only, NO bid
 * amounts, no purse, nothing financial. Design language borrowed
 * from franchise squad-reveal graphics (IPL-style): team branding
 * dominant, player photos in a grid with name plates, captain
 * badged, bold typography on a dark team-colour gradient, sponsor
 * branding last in the footer. Portrait 4:5 so it reads well on a
 * phone and shares cleanly on WhatsApp.
 *
 * Two renderers share one model and one layout solver:
 *   buildTeamPosterDoc   — jsPDF poster (210 x 262.5mm, 4:5)
 *   drawTeamPosterCanvas — Canvas 2D poster (PNG for WhatsApp)
 * Player order matches the roster: categories by base price
 * descending, players by base price descending inside (flat
 * base-price order with no categories). Ordering only — prices are
 * stripped from the model and never drawn.
 *
 * No asset imports: fonts/images arrive as data from the caller
 * (pdfGenerator.js in the browser, the Node sample generator), so
 * the model and layout are unit-testable.
 */

import { jsPDF } from 'jspdf';
import { buildRosterModel } from './teamRosterPdf.js';

export const POSTER_PAGE = { width: 210, height: 262.5 }; // mm, 4:5 portrait

const INK = [10, 15, 30];
const NAVY = [10, 15, 40];
const WHITE = [255, 255, 255];
const GOLD = [217, 164, 32];
const GOLD_DEEP = [146, 64, 14];
const AMBER = [253, 224, 71];
const RED = [225, 29, 46];
const ORANGE = [249, 115, 22];

// Vivid accents cycled for initials avatars / serial chips so a
// squad without photos still looks alive.
const ACCENTS = [
  [124, 58, 237], // violet
  [2, 132, 199], // sky
  [5, 150, 105], // emerald
  [219, 39, 119], // pink
  [234, 88, 12], // orange
  [37, 99, 235], // blue
  [13, 148, 136], // teal
  [225, 29, 46], // red
];

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const luminance = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

const initialsOf = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

function formatEventDate(value) {
  if (!value) return '';
  const text = String(value);
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dateOnly) return text;
  const date = new Date(
    Number(dateOnly[1]),
    Number(dateOnly[2]) - 1,
    Number(dateOnly[3])
  );
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Shape team/players/categories/event into the poster model.
 * Ordering reuses the roster model (categories by base price
 * descending, players by base price descending, flat list when the
 * event has no categories) and then strips everything financial:
 * entries carry id, name, role, category, serial and captain/icon
 * flags only — no price fields anywhere in the output.
 */
export function buildTeamPosterModel(team, players, categories, event) {
  const roster = buildRosterModel(team, players, categories, event);
  const entries = [];
  roster.groups.forEach((group) => {
    group.players.forEach((player) => {
      const role = player.position || player.specialty || '';
      const categoryName =
        roster.hasCategories && !group.isUncategorised ? group.category.name : '';
      entries.push({
        id: player.id,
        name: player.name || 'Player',
        initials: initialsOf(player.name),
        role,
        categoryName,
        categoryColor: group.category.color || null,
        serial: player.serial || '',
        isCaptain: Boolean(player.isCaptain),
        isIcon: Boolean(player.isIcon),
      });
    });
  });

  return {
    teamName: roster.teamName,
    teamColor: roster.teamColor,
    teamInitials: initialsOf(roster.teamName),
    eventName: roster.eventName,
    eventDate: formatEventDate(roster.eventDate),
    hasCategories: roster.hasCategories,
    playerCount: entries.length,
    entries,
  };
}

/**
 * Grid layout in mm for a squad of `playerCount`, shared by both
 * renderers. 13–15 players land in a 5x3 grid on one 4:5 page;
 * larger squads add columns/rows and cells shrink gracefully.
 */
export function posterLayout(playerCount) {
  const margin = 10;
  const contentWidth = POSTER_PAGE.width - margin * 2;
  const gridTop = 52;
  const footerTop = POSTER_PAGE.height - 14;
  const availableHeight = footerTop - gridTop;
  const gap = 3.5;

  const count = Math.max(0, playerCount);
  const cols = count <= 6 ? 3 : count <= 12 ? 4 : count <= 20 ? 5 : 6;
  const rows = Math.max(1, Math.ceil(count / cols));
  const cellWidth = (contentWidth - (cols - 1) * gap) / cols;
  const cellHeight = Math.min(
    (availableHeight - (rows - 1) * gap) / rows,
    cellWidth * 1.75
  );
  const namePlateHeight = Math.min(14, Math.max(10, cellHeight * 0.24));
  const photoHeight = cellHeight - namePlateHeight;
  const gridHeight = rows * cellHeight + (rows - 1) * gap;
  const gridY = gridTop + Math.max(0, (availableHeight - gridHeight) / 2);
  // Centre an incomplete last row (13 players in a 5-wide grid)
  // instead of leaving the empty cells hanging on the right.
  const lastRowCount = count === 0 ? 0 : count - (rows - 1) * cols;
  const lastRowOffset =
    lastRowCount > 0 && lastRowCount < cols
      ? ((cols - lastRowCount) * (cellWidth + gap)) / 2
      : 0;

  return {
    margin,
    contentWidth,
    gridTop,
    footerTop,
    gap,
    cols,
    rows,
    cellWidth,
    cellHeight,
    namePlateHeight,
    photoHeight,
    gridY,
    cellX: (index) =>
      margin +
      (Math.floor(index / cols) === rows - 1 ? lastRowOffset : 0) +
      (index % cols) * (cellWidth + gap),
    cellY: (index) => gridY + Math.floor(index / cols) * (cellHeight + gap),
  };
}

/** Gradient stops derived from the team colour, kept dark enough
 *  for white text even when the team colour is bright yellow. */
export function posterGradientStops(teamColor) {
  let base = teamColor || RED;
  if (luminance(base) > 0.55) base = mix(base, [0, 0, 0], 0.45);
  // Warm team colours flare toward orange; cool ones toward fuchsia
  // (blue into orange goes muddy).
  const warm = base[0] >= base[1] && base[0] >= base[2];
  const flare = warm ? ORANGE : [192, 38, 211];
  return [
    mix(base, NAVY, 0.78),
    mix(base, NAVY, 0.42),
    base,
    mix(base, flare, 0.45),
  ];
}

const gradientColor = (stops, t) => {
  const scaled = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const index = Math.floor(scaled);
  return mix(stops[index], stops[index + 1], scaled - index);
};

const FOOTER_STOPS = [
  [124, 58, 237], [225, 29, 46], [249, 115, 22], [253, 224, 71],
];

/**
 * Build the poster PDF. `assets` may contain:
 *   fonts: { regular, semibold, bold } base64 TTFs
 *   powerAuctionLogo / teamLogo / eventLogo: { data, format, width, height }
 *   playerPhotos: { [playerId]: { data, format, width, height } }
 * Photos are cover-cropped into their cells by the renderer.
 */
export function buildTeamPosterDoc(team, players, categories, event, assets = {}) {
  const model = buildTeamPosterModel(team, players, categories, event);
  const layout = posterLayout(model.playerCount);
  const stops = posterGradientStops(model.teamColor);
  const doc = new jsPDF({
    unit: 'mm',
    format: [POSTER_PAGE.width, POSTER_PAGE.height],
    compress: true,
  });
  const pageWidth = POSTER_PAGE.width;
  const pageHeight = POSTER_PAGE.height;
  const { margin, contentWidth } = layout;

  const hasFonts = Boolean(assets.fonts?.regular && assets.fonts?.bold);
  if (hasFonts) {
    doc.addFileToVFS('PlusJakartaSans-Regular.ttf', assets.fonts.regular);
    doc.addFont('PlusJakartaSans-Regular.ttf', 'PlusJakartaSans', 'normal');
    if (assets.fonts.semibold) {
      doc.addFileToVFS('PlusJakartaSans-SemiBold.ttf', assets.fonts.semibold);
      doc.addFont('PlusJakartaSans-SemiBold.ttf', 'PlusJakartaSans', 'semibold');
    }
    doc.addFileToVFS('PlusJakartaSans-Bold.ttf', assets.fonts.bold);
    doc.addFont('PlusJakartaSans-Bold.ttf', 'PlusJakartaSans', 'bold');
  }
  const font = hasFonts ? 'PlusJakartaSans' : 'helvetica';
  const semi = hasFonts && assets.fonts.semibold ? 'semibold' : 'bold';

  const setText = (size, style, color) => {
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const fitSize = (text, maxWidth, maxSize, minSize, style) => {
    let size = maxSize;
    doc.setFont(font, style);
    while (size > minSize) {
      doc.setFontSize(size);
      if (doc.getTextWidth(text) <= maxWidth) break;
      size -= 0.5;
    }
    doc.setFontSize(size);
    return size;
  };
  const truncate = (text, maxWidth, size, style) => {
    const value = String(text || '');
    doc.setFont(font, style);
    doc.setFontSize(size);
    if (doc.getTextWidth(value) <= maxWidth) return value;
    let out = value;
    while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
  };

  // ---------- Background ----------
  const drawGradient = (x, y, width, height, gradientStops) => {
    const steps = 72;
    const stepWidth = width / steps;
    for (let i = 0; i < steps; i += 1) {
      doc.setFillColor(...gradientColor(gradientStops, i / (steps - 1)));
      doc.rect(x + i * stepWidth, y, stepWidth + 0.15, height, 'F');
    }
  };
  drawGradient(0, 0, pageWidth, pageHeight, stops);
  // Darken the lower half slightly so name plates stay readable.
  doc.saveGraphicsState();
  doc.setGState(new doc.GState({ opacity: 0.22 }));
  doc.setFillColor(...INK);
  doc.rect(0, pageHeight * 0.45, pageWidth, pageHeight * 0.55, 'F');
  doc.restoreGraphicsState();
  // Decorative rings + confetti.
  doc.saveGraphicsState();
  doc.setGState(new doc.GState({ opacity: 0.14 }));
  doc.setFillColor(...WHITE);
  doc.circle(pageWidth - 14, 6, 20, 'F');
  doc.circle(pageWidth - 52, 44, 12, 'F');
  doc.circle(40, -10, 16, 'F');
  doc.circle(8, pageHeight - 30, 13, 'F');
  doc.setGState(new doc.GState({ opacity: 0.5 }));
  [[150, 10], [172, 30], [96, 8], [188, 18], [16, 120], [196, 150], [10, 210], [198, 226]]
    .forEach(([x, y], i) => {
      doc.setFillColor(...(i % 2 ? AMBER : [103, 232, 249]));
      doc.circle(x, y, 1.1, 'F');
    });
  doc.restoreGraphicsState();

  // ---------- Header ----------
  // Eyebrow pill.
  doc.setFillColor(...AMBER);
  doc.roundedRect(margin, 7, 30, 6.4, 3.2, 3.2, 'F');
  setText(7.5, 'bold', [69, 26, 3]);
  doc.text('TEAM SQUAD', margin + 3.6, 11.3, { charSpace: 0.5 });
  // Squad count chip, right of the eyebrow.
  if (model.playerCount > 0) {
    const chipText = `${model.playerCount} PLAYERS`;
    setText(7.5, 'bold', WHITE);
    const chipWidth = doc.getTextWidth(chipText) + 8;
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.25 }));
    doc.setFillColor(...INK);
    doc.roundedRect(margin + 33, 7, chipWidth, 6.4, 3.2, 3.2, 'F');
    doc.restoreGraphicsState();
    doc.text(chipText, margin + 37, 11.3, { charSpace: 0.4 });
  }

  const drawLogoTile = (image, x, y, size, radius = 3) => {
    doc.setFillColor(...WHITE);
    doc.roundedRect(x, y, size, size, radius, radius, 'F');
    if (!image?.data) return false;
    const pad = size * 0.07;
    const box = size - pad * 2;
    const ratio = image.width && image.height ? image.width / image.height : 1;
    const w = ratio >= 1 ? box : box * ratio;
    const h = ratio >= 1 ? box / ratio : box;
    try {
      doc.addImage(image.data, image.format || 'PNG', x + (size - w) / 2, y + (size - h) / 2, w, h);
      return true;
    } catch (e) {
      return false;
    }
  };

  // Team logo leads the header, beside the team name.
  const teamMarkSize = 26;
  const teamMarkY = 16.5;
  if (!drawLogoTile(assets.teamLogo, margin, teamMarkY, teamMarkSize, 4)) {
    doc.setFillColor(...WHITE);
    doc.roundedRect(margin, teamMarkY, teamMarkSize, teamMarkSize, 4, 4, 'F');
    setText(15, 'bold', mix(model.teamColor, INK, 0.25));
    doc.text(model.teamInitials, margin + teamMarkSize / 2, teamMarkY + 17, {
      align: 'center',
    });
  }

  const titleX = margin + teamMarkSize + 5;
  const eventLogoWidth = assets.eventLogo?.data ? 19 : 0;
  const titleMaxWidth = pageWidth - margin - eventLogoWidth - titleX;
  const teamName = model.teamName.toUpperCase();
  const nameSize = fitSize(teamName, titleMaxWidth, 27, 13, 'bold');
  setText(nameSize, 'bold', WHITE);
  doc.text(teamName, titleX, 30);
  const eventLine = model.eventDate
    ? `${model.eventName}  •  ${model.eventDate}`
    : model.eventName;
  setText(10, semi, [254, 243, 199]);
  doc.text(truncate(eventLine, titleMaxWidth, 10, semi), titleX, 37.5);
  setText(8, 'normal', [226, 232, 240]);
  doc.text('Squad announcement', titleX, 43);

  if (assets.eventLogo?.data) {
    drawLogoTile(assets.eventLogo, pageWidth - margin - 15, 16.5, 15, 3);
  }

  // ---------- Player grid ----------
  const { cellWidth, cellHeight, photoHeight, namePlateHeight } = layout;
  const nameSizeForCell = Math.min(11, Math.max(7, cellWidth * 0.3));
  const metaSizeForCell = Math.min(7.5, Math.max(5.5, cellWidth * 0.2));

  const pill = (text, centerX, centerY, bg, fg, size = 5.5) => {
    setText(size, 'bold', fg);
    const w = doc.getTextWidth(text) + 4.5;
    const h = size * 0.62 + 1.6;
    doc.setFillColor(...bg);
    doc.roundedRect(centerX - w / 2, centerY - h / 2, w, h, h / 2, h / 2, 'F');
    doc.text(text, centerX, centerY + size * 0.24, { align: 'center', charSpace: 0.3 });
    return w;
  };

  const drawPlayerCard = (entry, index) => {
    const x = layout.cellX(index);
    const y = layout.cellY(index);
    const accent = ACCENTS[index % ACCENTS.length];

    // Card
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.34 }));
    doc.setFillColor(...INK);
    doc.roundedRect(x, y, cellWidth, cellHeight, 3, 3, 'F');
    doc.restoreGraphicsState();
    doc.setDrawColor(...(entry.isCaptain ? GOLD : WHITE));
    doc.setLineWidth(entry.isCaptain ? 0.7 : 0.25);
    if (!entry.isCaptain) {
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.35 }));
    }
    doc.roundedRect(x, y, cellWidth, cellHeight, 3, 3, 'S');
    if (!entry.isCaptain) doc.restoreGraphicsState();

    // Photo (cover-cropped) or initials avatar
    const inset = 1.4;
    const photoX = x + inset;
    const photoY = y + inset;
    const photoW = cellWidth - inset * 2;
    const photoH = photoHeight - inset;
    const photo = assets.playerPhotos?.[entry.id];
    let drewPhoto = false;
    if (photo?.data && photo.width && photo.height) {
      const scale = Math.max(photoW / photo.width, photoH / photo.height);
      const drawW = photo.width * scale;
      const drawH = photo.height * scale;
      doc.saveGraphicsState();
      doc.roundedRect(photoX, photoY, photoW, photoH, 2.2, 2.2, null);
      doc.clip();
      doc.discardPath();
      try {
        doc.addImage(
          photo.data,
          photo.format || 'JPEG',
          photoX + (photoW - drawW) / 2,
          photoY + (photoH - drawH) / 2,
          drawW,
          drawH
        );
        drewPhoto = true;
      } catch (e) {
        drewPhoto = false;
      }
      doc.restoreGraphicsState();
    }
    if (!drewPhoto) {
      // Vibrant two-tone avatar: accent blended into the team colour.
      const avatarStops = [mix(accent, INK, 0.25), mix(model.teamColor, accent, 0.45)];
      doc.saveGraphicsState();
      doc.roundedRect(photoX, photoY, photoW, photoH, 2.2, 2.2, null);
      doc.clip();
      doc.discardPath();
      drawGradient(photoX, photoY, photoW, photoH, avatarStops);
      doc.setGState(new doc.GState({ opacity: 0.18 }));
      doc.setFillColor(...WHITE);
      doc.circle(photoX + photoW * 0.82, photoY + photoH * 0.16, photoW * 0.34, 'F');
      doc.restoreGraphicsState();
      setText(Math.min(20, photoW * 0.52), 'bold', WHITE);
      doc.text(entry.initials, x + cellWidth / 2, photoY + photoH / 2 + photoW * 0.18, {
        align: 'center',
      });
    }

    // Serial chip, top-left of the photo.
    if (entry.serial) {
      setText(6, 'bold', WHITE);
      const chipText = `#${entry.serial}`;
      const chipW = doc.getTextWidth(chipText) + 4;
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.55 }));
      doc.setFillColor(...INK);
      doc.roundedRect(photoX + 1.6, photoY + 1.6, chipW, 5, 2.5, 2.5, 'F');
      doc.restoreGraphicsState();
      doc.text(chipText, photoX + 1.6 + chipW / 2, photoY + 5.1, { align: 'center' });
    }
    // Icon tag, top-right.
    if (entry.isIcon) {
      setText(5.5, 'bold', WHITE);
      const tagW = doc.getTextWidth('ICON') + 4.5;
      pill('ICON', photoX + photoW - tagW / 2 - 1.6, photoY + 4.1, GOLD, WHITE);
    }
    // Captain pill overlapping the photo's bottom edge.
    if (entry.isCaptain) {
      pill('CAPTAIN', x + cellWidth / 2, photoY + photoH, GOLD, [69, 26, 3], 6);
    }

    // Name plate
    const plateY = y + photoHeight;
    const name = truncate(entry.name, cellWidth - 3, nameSizeForCell, 'bold');
    setText(nameSizeForCell, 'bold', entry.isCaptain ? AMBER : WHITE);
    doc.text(name, x + cellWidth / 2, plateY + namePlateHeight * 0.46, {
      align: 'center',
    });
    const metaParts = [entry.role, entry.categoryName].filter(Boolean);
    if (metaParts.length > 0) {
      const metaText = metaParts.join('  •  ');
      const metaSize = fitSize(metaText, cellWidth - 3, metaSizeForCell, 5, semi);
      const meta = truncate(metaText, cellWidth - 3, metaSize, semi);
      setText(metaSize, semi, [203, 213, 225]);
      doc.text(meta, x + cellWidth / 2, plateY + namePlateHeight * 0.8, {
        align: 'center',
      });
    }
  };

  if (model.playerCount === 0) {
    setText(13, semi, WHITE);
    doc.text('No players bought yet.', pageWidth / 2, layout.gridY + 30, {
      align: 'center',
    });
  } else {
    model.entries.forEach(drawPlayerCard);
  }

  // ---------- Footer (PowerAuction comes last) ----------
  drawGradient(margin, pageHeight - 12.5, contentWidth, 0.9, FOOTER_STOPS);
  if (assets.powerAuctionLogo?.data) {
    try {
      doc.addImage(
        assets.powerAuctionLogo.data,
        assets.powerAuctionLogo.format || 'PNG',
        margin,
        pageHeight - 10.5,
        6,
        6
      );
    } catch (e) {
      // footer logo is decorative
    }
  }
  setText(8, semi, WHITE);
  doc.text('Powered by PowerAuction', margin + 7.5, pageHeight - 6);
  setText(7.5, 'normal', [226, 232, 240]);
  doc.text('thepowerauction.com', pageWidth - margin, pageHeight - 6, {
    align: 'right',
  });

  return doc;
}

/**
 * Draw the poster on a Canvas 2D context (PNG export). The canvas
 * should already be sized to the 4:5 ratio (e.g. 1600x2000); all
 * geometry is computed in the same mm space as the PDF and scaled.
 * `assets` images are drawable objects with width/height
 * (HTMLImageElement in the browser):
 *   teamLogo / eventLogo / powerAuctionLogo, playerPhotos {id: img}
 *   fontFamily: CSS font family already loaded by the caller.
 */
export function drawTeamPosterCanvas(canvas, model, assets = {}) {
  const ctx = canvas.getContext('2d');
  const scale = canvas.width / POSTER_PAGE.width;
  const layout = posterLayout(model.playerCount);
  const stops = posterGradientStops(model.teamColor);
  const fontFamily = assets.fontFamily || 'sans-serif';
  const { margin, contentWidth } = layout;
  const pageWidth = POSTER_PAGE.width;
  const pageHeight = POSTER_PAGE.height;

  ctx.save();
  ctx.scale(scale, scale);
  const rgb = ([r, g, b], alpha = 1) => `rgba(${r},${g},${b},${alpha})`;
  const setFont = (sizePt, weight) => {
    // jsPDF sizes are points; 1pt = 0.3528mm.
    ctx.font = `${weight} ${sizePt * 0.3528}px ${fontFamily}`;
  };
  const textWidth = (text, sizePt, weight) => {
    setFont(sizePt, weight);
    return ctx.measureText(text).width;
  };
  const fitSize = (text, maxWidth, maxSize, minSize, weight) => {
    let size = maxSize;
    while (size > minSize && textWidth(text, size, weight) > maxWidth) size -= 0.5;
    return size;
  };
  const truncate = (text, maxWidth, sizePt, weight) => {
    const value = String(text || '');
    if (textWidth(value, sizePt, weight) <= maxWidth) return value;
    let out = value;
    while (out.length > 1 && textWidth(`${out}…`, sizePt, weight) > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
  };
  const roundedRectPath = (x, y, w, h, r) => {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.arcTo(x + w, y, x + w, y + radius, radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
    ctx.lineTo(x + radius, y + h);
    ctx.arcTo(x, y + h, x, y + h - radius, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
  };
  const linearGradient = (x0, y0, x1, y1, gradientStops) => {
    const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
    gradientStops.forEach((stop, i) => {
      gradient.addColorStop(i / (gradientStops.length - 1), rgb(stop));
    });
    return gradient;
  };

  // ---------- Background ----------
  ctx.fillStyle = linearGradient(0, 0, pageWidth, pageHeight * 0.7, stops);
  ctx.fillRect(0, 0, pageWidth, pageHeight);
  ctx.fillStyle = rgb(INK, 0.22);
  ctx.fillRect(0, pageHeight * 0.45, pageWidth, pageHeight * 0.55);
  ctx.fillStyle = rgb(WHITE, 0.14);
  [[pageWidth - 14, 6, 20], [pageWidth - 52, 44, 12], [40, -10, 16], [8, pageHeight - 30, 13]]
    .forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  [[150, 10], [172, 30], [96, 8], [188, 18], [16, 120], [196, 150], [10, 210], [198, 226]]
    .forEach(([x, y], i) => {
      ctx.fillStyle = rgb(i % 2 ? AMBER : [103, 232, 249], 0.5);
      ctx.beginPath();
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    });

  // ---------- Header ----------
  ctx.fillStyle = rgb(AMBER);
  roundedRectPath(margin, 7, 30, 6.4, 3.2);
  ctx.fill();
  ctx.fillStyle = rgb([69, 26, 3]);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  setFont(7.5, 700);
  ctx.fillText('TEAM SQUAD', margin + 3.6, 11.3);
  if (model.playerCount > 0) {
    const chipText = `${model.playerCount} PLAYERS`;
    const chipWidth = textWidth(chipText, 7.5, 700) + 8;
    ctx.fillStyle = rgb(INK, 0.25);
    roundedRectPath(margin + 33, 7, chipWidth, 6.4, 3.2);
    ctx.fill();
    ctx.fillStyle = rgb(WHITE);
    setFont(7.5, 700);
    ctx.fillText(chipText, margin + 37, 11.3);
  }

  const drawLogoTile = (image, x, y, size, radius = 3) => {
    ctx.fillStyle = rgb(WHITE);
    roundedRectPath(x, y, size, size, radius);
    ctx.fill();
    if (!image || !image.width || !image.height) return false;
    const pad = size * 0.07;
    const box = size - pad * 2;
    const ratio = image.width / image.height;
    const w = ratio >= 1 ? box : box * ratio;
    const h = ratio >= 1 ? box / ratio : box;
    try {
      ctx.drawImage(image, x + (size - w) / 2, y + (size - h) / 2, w, h);
      return true;
    } catch (e) {
      return false;
    }
  };

  const teamMarkSize = 26;
  const teamMarkY = 16.5;
  if (!drawLogoTile(assets.teamLogo, margin, teamMarkY, teamMarkSize, 4)) {
    ctx.fillStyle = rgb(mix(model.teamColor, INK, 0.25));
    ctx.textAlign = 'center';
    setFont(15, 700);
    ctx.fillText(model.teamInitials, margin + teamMarkSize / 2, teamMarkY + 17);
    ctx.textAlign = 'left';
  }

  const titleX = margin + teamMarkSize + 5;
  const eventLogoWidth = assets.eventLogo ? 19 : 0;
  const titleMaxWidth = pageWidth - margin - eventLogoWidth - titleX;
  const teamName = model.teamName.toUpperCase();
  const nameSize = fitSize(teamName, titleMaxWidth, 27, 13, 700);
  ctx.fillStyle = rgb(WHITE);
  setFont(nameSize, 700);
  ctx.fillText(teamName, titleX, 30);
  const eventLine = model.eventDate
    ? `${model.eventName}  •  ${model.eventDate}`
    : model.eventName;
  ctx.fillStyle = rgb([254, 243, 199]);
  setFont(10, 600);
  ctx.fillText(truncate(eventLine, titleMaxWidth, 10, 600), titleX, 37.5);
  ctx.fillStyle = rgb([226, 232, 240]);
  setFont(8, 400);
  ctx.fillText('Squad announcement', titleX, 43);

  if (assets.eventLogo) {
    drawLogoTile(assets.eventLogo, pageWidth - margin - 15, 16.5, 15, 3);
  }

  // ---------- Player grid ----------
  const { cellWidth, cellHeight, photoHeight, namePlateHeight } = layout;
  const nameSizeForCell = Math.min(11, Math.max(7, cellWidth * 0.3));
  const metaSizeForCell = Math.min(7.5, Math.max(5.5, cellWidth * 0.2));

  const pill = (text, centerX, centerY, bg, fg, size = 5.5) => {
    const w = textWidth(text, size, 700) + 4.5;
    const h = size * 0.62 + 1.6;
    ctx.fillStyle = rgb(bg);
    roundedRectPath(centerX - w / 2, centerY - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = rgb(fg);
    ctx.textAlign = 'center';
    setFont(size, 700);
    ctx.fillText(text, centerX, centerY + size * 0.24);
    ctx.textAlign = 'left';
    return w;
  };

  const drawPlayerCard = (entry, index) => {
    const x = layout.cellX(index);
    const y = layout.cellY(index);
    const accent = ACCENTS[index % ACCENTS.length];

    ctx.fillStyle = rgb(INK, 0.34);
    roundedRectPath(x, y, cellWidth, cellHeight, 3);
    ctx.fill();
    ctx.strokeStyle = entry.isCaptain ? rgb(GOLD) : rgb(WHITE, 0.35);
    ctx.lineWidth = entry.isCaptain ? 0.7 : 0.25;
    roundedRectPath(x, y, cellWidth, cellHeight, 3);
    ctx.stroke();

    const inset = 1.4;
    const photoX = x + inset;
    const photoY = y + inset;
    const photoW = cellWidth - inset * 2;
    const photoH = photoHeight - inset;
    const photo = assets.playerPhotos?.[entry.id];
    let drewPhoto = false;
    if (photo && photo.width && photo.height) {
      const coverScale = Math.max(photoW / photo.width, photoH / photo.height);
      const drawW = photo.width * coverScale;
      const drawH = photo.height * coverScale;
      ctx.save();
      roundedRectPath(photoX, photoY, photoW, photoH, 2.2);
      ctx.clip();
      try {
        ctx.drawImage(
          photo,
          photoX + (photoW - drawW) / 2,
          photoY + (photoH - drawH) / 2,
          drawW,
          drawH
        );
        drewPhoto = true;
      } catch (e) {
        drewPhoto = false;
      }
      ctx.restore();
    }
    if (!drewPhoto) {
      ctx.save();
      roundedRectPath(photoX, photoY, photoW, photoH, 2.2);
      ctx.clip();
      ctx.fillStyle = linearGradient(photoX, photoY, photoX + photoW, photoY + photoH, [
        mix(accent, INK, 0.25),
        mix(model.teamColor, accent, 0.45),
      ]);
      ctx.fillRect(photoX, photoY, photoW, photoH);
      ctx.fillStyle = rgb(WHITE, 0.18);
      ctx.beginPath();
      ctx.arc(photoX + photoW * 0.82, photoY + photoH * 0.16, photoW * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = rgb(WHITE);
      ctx.textAlign = 'center';
      setFont(Math.min(20, photoW * 0.52), 700);
      ctx.fillText(entry.initials, x + cellWidth / 2, photoY + photoH / 2 + photoW * 0.18);
      ctx.textAlign = 'left';
    }

    if (entry.serial) {
      const chipText = `#${entry.serial}`;
      const chipW = textWidth(chipText, 6, 700) + 4;
      ctx.fillStyle = rgb(INK, 0.55);
      roundedRectPath(photoX + 1.6, photoY + 1.6, chipW, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = rgb(WHITE);
      ctx.textAlign = 'center';
      setFont(6, 700);
      ctx.fillText(chipText, photoX + 1.6 + chipW / 2, photoY + 5.1);
      ctx.textAlign = 'left';
    }
    if (entry.isIcon) {
      const tagW = textWidth('ICON', 5.5, 700) + 4.5;
      pill('ICON', photoX + photoW - tagW / 2 - 1.6, photoY + 4.1, GOLD, WHITE);
    }
    if (entry.isCaptain) {
      pill('CAPTAIN', x + cellWidth / 2, photoY + photoH, GOLD, [69, 26, 3], 6);
    }

    const plateY = y + photoHeight;
    const name = truncate(entry.name, cellWidth - 3, nameSizeForCell, 700);
    ctx.fillStyle = rgb(entry.isCaptain ? AMBER : WHITE);
    ctx.textAlign = 'center';
    setFont(nameSizeForCell, 700);
    ctx.fillText(name, x + cellWidth / 2, plateY + namePlateHeight * 0.46);
    const metaParts = [entry.role, entry.categoryName].filter(Boolean);
    if (metaParts.length > 0) {
      const metaText = metaParts.join('  •  ');
      const metaSize = fitSize(metaText, cellWidth - 3, metaSizeForCell, 5, 600);
      const meta = truncate(metaText, cellWidth - 3, metaSize, 600);
      ctx.fillStyle = rgb([203, 213, 225]);
      setFont(metaSize, 600);
      ctx.fillText(meta, x + cellWidth / 2, plateY + namePlateHeight * 0.8);
    }
    ctx.textAlign = 'left';
  };

  if (model.playerCount === 0) {
    ctx.fillStyle = rgb(WHITE);
    ctx.textAlign = 'center';
    setFont(13, 600);
    ctx.fillText('No players bought yet.', pageWidth / 2, layout.gridY + 30);
    ctx.textAlign = 'left';
  } else {
    model.entries.forEach(drawPlayerCard);
  }

  // ---------- Footer (PowerAuction comes last) ----------
  ctx.fillStyle = linearGradient(margin, 0, margin + contentWidth, 0, FOOTER_STOPS);
  ctx.fillRect(margin, pageHeight - 12.5, contentWidth, 0.9);
  if (assets.powerAuctionLogo) {
    try {
      ctx.drawImage(assets.powerAuctionLogo, margin, pageHeight - 10.5, 6, 6);
    } catch (e) {
      // footer logo is decorative
    }
  }
  ctx.fillStyle = rgb(WHITE);
  setFont(8, 600);
  ctx.fillText('Powered by PowerAuction', margin + 7.5, pageHeight - 6);
  ctx.fillStyle = rgb([226, 232, 240]);
  ctx.textAlign = 'right';
  setFont(7.5, 400);
  ctx.fillText('thepowerauction.com', pageWidth - margin, pageHeight - 6);
  ctx.textAlign = 'left';

  ctx.restore();
}
