/**
 * Highest Sold Players PDF export.
 *
 * Vibrant celebration-poster design: gradient header, podium-style
 * top three, colourful rank/team accents and PowerAuction branding
 * last in the footer. Ranking itself lives in
 * lib/highestSoldPlayers.js and is shared with the in-app list.
 *
 * This module has no browser asset imports. Fonts, logos and photos
 * arrive as data from pdfGenerator.js (or from the Node sample
 * generator), which also makes the document unit-testable.
 */

import { jsPDF } from 'jspdf';
import {
  highestSoldLimitLabel,
  normalizeHighestSoldLimit,
  rankHighestSoldPlayers,
} from '../lib/highestSoldPlayers.js';
import { formatINR } from './teamRosterPdf.js';

const INK = [10, 15, 30];
const INK_SOFT = [30, 41, 59];
const MUTED = [100, 116, 139];
const RED = [225, 29, 46];
const HAIRLINE = [226, 232, 240];
const WHITE = [255, 255, 255];

const MEDALS = {
  1: {
    fill: [217, 164, 32], deep: [146, 64, 14], price: [194, 65, 12],
    from: [255, 251, 199], to: [253, 224, 130], label: 'GOLD',
  },
  2: {
    fill: [100, 116, 139], deep: [51, 65, 85], price: [71, 85, 105],
    from: [248, 250, 252], to: [203, 213, 225], label: 'SILVER',
  },
  3: {
    fill: [194, 96, 24], deep: [124, 45, 18], price: [194, 65, 12],
    from: [255, 247, 230], to: [254, 205, 150], label: 'BRONZE',
  },
};

// Vivid accents cycled through ranks 4+ (badges + prices).
const RANK_COLORS = [
  [124, 58, 237], // violet
  [2, 132, 199], // sky
  [5, 150, 105], // emerald
  [219, 39, 119], // pink
  [234, 88, 12], // orange
  [37, 99, 235], // blue
  [13, 148, 136], // teal
];

const HEADER_STOPS = [
  [17, 24, 82], // deep navy
  [76, 29, 149], // violet
  [168, 24, 110], // magenta
  [225, 29, 46], // PowerAuction red
  [249, 115, 22], // orange
];

const FOOTER_STOPS = [
  [124, 58, 237], [225, 29, 46], [249, 115, 22], [253, 224, 71],
];

const parseHexColor = (hex, fallback) => {
  if (typeof hex !== 'string') return fallback;
  const match = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!match) return fallback;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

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

export function buildHighestSoldModel(
  players,
  teams,
  categories,
  event,
  limit = 10
) {
  const normalizedLimit = normalizeHighestSoldLimit(limit);
  const allRanked = rankHighestSoldPlayers(players, teams, categories, 'all');
  const entries =
    normalizedLimit === 'all'
      ? allRanked
      : allRanked.slice(0, normalizedLimit);
  const limitLabel = highestSoldLimitLabel(normalizedLimit, entries.length);

  return {
    eventName: event?.name || 'Auction Event',
    eventDate: formatEventDate(
      event?.date || event?.event_date || event?.auction_date || ''
    ),
    limit: normalizedLimit,
    limitLabel,
    title:
      normalizedLimit === 'all'
        ? 'Highest Sold Players'
        : `${limitLabel} Highest Sold Players`,
    entries,
    totalSoldCount: allRanked.length,
    shownCount: entries.length,
    totalShownValue: entries.reduce((sum, entry) => sum + entry.finalPrice, 0),
    topPrice: entries[0]?.finalPrice || 0,
    teamsRepresented: new Set(
      entries.map((entry) => entry.teamId || entry.teamName)
    ).size,
  };
}

/**
 * Build the PDF. `assets` may contain:
 *   fonts: { regular, semibold, bold } base64 TTFs
 *   powerAuctionLogo / eventLogo: { data, format, width, height }
 *   playerPhotos: { [playerId]: { data, format } }
 *   teamLogos: { [teamId]: { data, format, width, height } }
 *   limit: 10 | 20 | 'all'
 */
export function buildHighestSoldPlayersDoc(
  players,
  teams,
  categories,
  event,
  assets = {}
) {
  const model = buildHighestSoldModel(
    players,
    teams,
    categories,
    event,
    assets.limit ?? 10
  );
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const footerTop = pageHeight - 13;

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
  const money = (amount) => formatINR(amount, hasFonts ? '₹' : 'Rs. ');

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

  const drawLogoTile = (image, x, y, size, radius = 2.5) => {
    doc.setFillColor(...WHITE);
    doc.roundedRect(x, y, size, size, radius, radius, 'F');
    if (!image?.data) return false;
    const pad = size * 0.12;
    const box = size - pad * 2;
    const ratio = image.width && image.height ? image.width / image.height : 1;
    const width = ratio >= 1 ? box : box * ratio;
    const height = ratio >= 1 ? box / ratio : box;
    try {
      doc.addImage(
        image.data,
        image.format || 'PNG',
        x + (size - width) / 2,
        y + (size - height) / 2,
        width,
        height
      );
      return true;
    } catch (error) {
      return false;
    }
  };

  const drawInitials = (name, x, y, size, color) => {
    doc.setFillColor(...color);
    doc.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
    setText(size * 0.72, 'bold', WHITE);
    doc.text(initialsOf(name), x + size / 2, y + size * 0.66, {
      align: 'center',
    });
  };

  const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const gradientColor = (stops, t) => {
    const scaled = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
    const index = Math.floor(scaled);
    return lerp(stops[index], stops[index + 1], scaled - index);
  };
  // Horizontal multi-stop gradient (jsPDF has no native gradients).
  const drawGradient = (x, y, width, height, stops) => {
    const steps = 72;
    const stepWidth = width / steps;
    for (let i = 0; i < steps; i += 1) {
      doc.setFillColor(...gradientColor(stops, i / (steps - 1)));
      doc.rect(x + i * stepWidth, y, stepWidth + 0.15, height, 'F');
    }
  };

  // Soft tinted page with faint confetti so the sheet feels alive.
  const drawPageBackground = () => {
    doc.setFillColor(250, 247, 255);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.16 }));
    const dots = [
      [6, 70, 1.6], [204, 84, 2.0], [5, 128, 1.2], [205, 150, 1.5],
      [7, 196, 1.8], [203, 218, 1.2], [5, 252, 1.4], [205, 268, 1.7],
      [14, 282, 1.1], [196, 52, 1.3],
    ];
    dots.forEach(([x, y, r], index) => {
      doc.setFillColor(...RANK_COLORS[index % RANK_COLORS.length]);
      doc.circle(x, y, r, 'F');
    });
    doc.restoreGraphicsState();
  };
  drawPageBackground();

  // ---------- Header ----------
  const headerHeight = 38;
  drawGradient(0, 0, pageWidth, headerHeight, HEADER_STOPS);
  // Decorative translucent rings / confetti over the gradient.
  doc.saveGraphicsState();
  doc.rect(0, 0, pageWidth, headerHeight, null);
  doc.clip();
  doc.discardPath();
  doc.setGState(new doc.GState({ opacity: 0.16 }));
  doc.setFillColor(...WHITE);
  doc.circle(pageWidth - 18, 4, 17, 'F');
  doc.circle(pageWidth - 44, 34, 11, 'F');
  doc.circle(58, -8, 13, 'F');
  doc.setGState(new doc.GState({ opacity: 0.55 }));
  [[128, 8], [146, 27], [166, 11], [104, 30], [186, 29]].forEach(([x, y], i) => {
    doc.setFillColor(...(i % 2 ? [253, 224, 71] : [103, 232, 249]));
    doc.circle(x, y, 1.15, 'F');
  });
  doc.restoreGraphicsState();
  drawGradient(0, headerHeight, pageWidth, 1.4, FOOTER_STOPS);

  const eventLogoWidth = assets.eventLogo?.data ? 18 : 0;
  const titleMaxWidth = contentWidth - eventLogoWidth;
  // Amber eyebrow pill.
  doc.setFillColor(253, 224, 71);
  doc.roundedRect(margin, 5.5, 37, 6.4, 3.2, 3.2, 'F');
  setText(7.5, 'bold', [69, 26, 3]);
  doc.text('AUCTION RESULTS', margin + 3.4, 9.8, { charSpace: 0.5 });

  const title = model.title.toUpperCase();
  const titleSize = fitSize(title, titleMaxWidth, 24, 14, 'bold');
  setText(titleSize, 'bold', WHITE);
  doc.text(title, margin, 21.5);

  const eventLine = model.eventDate
    ? `${model.eventName}  •  ${model.eventDate}`
    : model.eventName;
  setText(9.5, semi, [254, 243, 199]);
  doc.text(truncate(eventLine, titleMaxWidth, 9.5, semi), margin, 29.5);

  if (assets.eventLogo?.data) {
    drawLogoTile(assets.eventLogo, pageWidth - margin - 15, 11, 15, 3);
  }

  // ---------- Summary strip ----------
  const summaryY = headerHeight + 5.5;
  const summaryHeight = 17;
  const stats = [
    {
      label: 'SHOWING',
      value: `${model.shownCount} / ${model.totalSoldCount}`,
      sub: model.totalSoldCount === 1 ? 'sold player' : 'sold players',
    },
    {
      label: 'HIGHEST PRICE',
      value: model.topPrice ? money(model.topPrice) : '—',
      sub: model.entries[0]?.name || 'no sales yet',
    },
    {
      label: 'COMBINED VALUE',
      value: money(model.totalShownValue),
      sub: 'players listed',
    },
    {
      label: 'TEAMS',
      value: String(model.teamsRepresented),
      sub: model.teamsRepresented === 1 ? 'team represented' : 'teams represented',
    },
  ];
  const cardGap = 3;
  const cardWidth = (contentWidth - cardGap * (stats.length - 1)) / stats.length;
  const statAccents = [
    [124, 58, 237], [225, 29, 46], [5, 150, 105], [2, 132, 199],
  ];
  const statTints = [
    [245, 240, 255], [255, 241, 242], [236, 253, 245], [240, 249, 255],
  ];
  stats.forEach((stat, index) => {
    const x = margin + index * (cardWidth + cardGap);
    const accent = statAccents[index % statAccents.length];
    doc.setFillColor(...statTints[index % statTints.length]);
    doc.roundedRect(x, summaryY, cardWidth, summaryHeight, 2.5, 2.5, 'F');
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, summaryY, cardWidth, summaryHeight, 2.5, 2.5, 'S');
    doc.setFillColor(...accent);
    doc.roundedRect(x, summaryY, cardWidth, 1.6, 0.7, 0.7, 'F');
    doc.rect(x, summaryY + 1, cardWidth, 0.8, 'F');
    setText(6.5, 'bold', accent);
    doc.text(stat.label, x + 4, summaryY + 6, { charSpace: 0.4 });
    const valueSize = fitSize(stat.value, cardWidth - 8, 13, 8.5, 'bold');
    setText(valueSize, 'bold', INK);
    doc.text(stat.value, x + 4, summaryY + 12.2);
    setText(6.5, 'normal', MUTED);
    doc.text(
      truncate(stat.sub, cardWidth - 8, 6.5, 'normal'),
      x + 4,
      summaryY + 15.6
    );
  });

  // ---------- Ranked table ----------
  const rankX = margin + 2;
  const photoX = margin + 17;
  const playerX = margin + 37;
  const teamX = margin + 98;
  const priceRight = pageWidth - margin - 3;
  const playerTextWidth = teamX - playerX - 4;
  let y = summaryY + summaryHeight + 4.5;

  const drawTableHeader = () => {
    drawGradient(margin, y, contentWidth, 8, [
      [76, 29, 149], [168, 24, 110], [225, 29, 46],
    ]);
    setText(7, 'bold', [254, 243, 199]);
    doc.text('RANK', rankX, y + 5.3, { charSpace: 0.4 });
    doc.text('PLAYER', photoX, y + 5.3, { charSpace: 0.4 });
    doc.text('TEAM', teamX, y + 5.3, { charSpace: 0.4 });
    doc.text('FINAL PRICE', priceRight, y + 5.3, {
      align: 'right',
      charSpace: 0.4,
    });
    y += 8;
  };

  const drawContinuationHeader = () => {
    drawGradient(0, 0, pageWidth, 16, HEADER_STOPS);
    drawGradient(0, 16, pageWidth, 1.2, FOOTER_STOPS);
    setText(11, 'bold', WHITE);
    doc.text(truncate(model.title.toUpperCase(), 150, 11, 'bold'), margin, 8);
    setText(7.5, semi, [254, 243, 199]);
    doc.text(`${model.eventName}  •  Highest Sold Players (continued)`, margin, 12.5);
    y = 21;
    drawTableHeader();
  };

  const spacious = model.shownCount <= 10;
  const rowHeightFor = (entry) =>
    entry.rank <= 3 ? (spacious ? 23 : 19) : spacious ? 17.5 : 15;

  const drawRank = (entry, rowY, rowHeight) => {
    const medal = MEDALS[entry.rank];
    const centerX = rankX + 6;
    const centerY = rowY + rowHeight / 2;
    if (medal) {
      doc.setFillColor(...medal.fill);
      doc.circle(centerX, centerY - 1.4, 6.1, 'F');
      doc.setDrawColor(...WHITE);
      doc.setLineWidth(0.7);
      doc.circle(centerX, centerY - 1.4, 4.9, 'S');
      doc.setDrawColor(...medal.deep);
      doc.setLineWidth(0.35);
      doc.circle(centerX, centerY - 1.4, 6.1, 'S');
      setText(11.5, 'bold', WHITE);
      doc.text(String(entry.rank), centerX, centerY - 0.1, { align: 'center' });
      setText(5.2, 'bold', medal.deep);
      doc.text(medal.label, centerX, rowY + rowHeight - 1.6, {
        align: 'center',
        charSpace: 0.3,
      });
      return;
    }
    const badge = RANK_COLORS[(entry.rank - 4) % RANK_COLORS.length];
    doc.setFillColor(...badge);
    doc.circle(centerX, centerY, 5.1, 'F');
    doc.setDrawColor(...WHITE);
    doc.setLineWidth(0.6);
    doc.circle(centerX, centerY, 4.1, 'S');
    setText(10.5, 'bold', WHITE);
    doc.text(String(entry.rank), centerX, centerY + 1.3, { align: 'center' });
  };

  const drawPlayerPhoto = (entry, rowY, rowHeight) => {
    const size = entry.rank <= 3 ? (spacious ? 17 : 14.5) : spacious ? 13 : 11.5;
    const photoY = rowY + (rowHeight - size) / 2;
    const photo = assets.playerPhotos?.[entry.id];
    const teamColor = parseHexColor(entry.teamColor, RED);

    if (photo?.data) {
      doc.saveGraphicsState();
      doc.roundedRect(photoX, photoY, size, size, 2.5, 2.5, null);
      doc.clip();
      doc.discardPath();
      try {
        doc.addImage(photo.data, photo.format || 'JPEG', photoX, photoY, size, size);
      } catch (error) {
        doc.setFillColor(...teamColor);
        doc.rect(photoX, photoY, size, size, 'F');
      }
      doc.restoreGraphicsState();
    } else {
      drawInitials(entry.name, photoX, photoY, size, teamColor);
    }
    const ring = MEDALS[entry.rank]?.fill || teamColor;
    doc.setDrawColor(...ring);
    doc.setLineWidth(entry.rank <= 3 ? 0.9 : 0.6);
    doc.roundedRect(photoX, photoY, size, size, 2.5, 2.5, 'S');
  };

  const drawTeam = (entry, rowY, rowHeight) => {
    const logoSize = entry.rank <= 3 ? (spacious ? 11 : 10) : spacious ? 9.5 : 8.5;
    const logoY = rowY + (rowHeight - logoSize) / 2;
    const teamLogo = assets.teamLogos?.[entry.teamId];
    const teamColor = parseHexColor(entry.teamColor, RED);
    let textX = teamX;

    if (teamLogo?.data && drawLogoTile(teamLogo, teamX, logoY, logoSize, 2)) {
      textX += logoSize + 3;
    } else {
      doc.setFillColor(...teamColor);
      doc.circle(teamX + 2.6, rowY + rowHeight / 2, 2.6, 'F');
      doc.setDrawColor(...WHITE);
      doc.setLineWidth(0.5);
      doc.circle(teamX + 2.6, rowY + rowHeight / 2, 1.7, 'S');
      textX += 7.5;
    }

    const available = Math.max(18, priceRight - 38 - textX);
    const teamName = truncate(entry.teamName, available, 9.5, semi);
    setText(9.5, semi, INK);
    doc.text(teamName, textX, rowY + rowHeight / 2 + 1.2);
  };

  const drawEntry = (entry) => {
    const rowHeight = rowHeightFor(entry);
    const medal = MEDALS[entry.rank];
    const teamColor = parseHexColor(entry.teamColor, RED);
    const accent = medal
      ? medal.fill
      : RANK_COLORS[(entry.rank - 4) % RANK_COLORS.length];
    const cardY = y + 0.8;
    const cardHeight = rowHeight - 1.6;

    // Card: gradient podium tint for the top three, white otherwise,
    // with a team-colour accent bar down the left edge.
    if (medal) {
      drawGradient(margin, cardY, contentWidth, cardHeight, [medal.from, medal.to]);
    } else {
      doc.setFillColor(...WHITE);
      doc.roundedRect(margin, cardY, contentWidth, cardHeight, 2.5, 2.5, 'F');
    }
    doc.setDrawColor(...(medal ? medal.fill : HAIRLINE));
    doc.setLineWidth(medal ? 0.55 : 0.3);
    doc.roundedRect(margin, cardY, contentWidth, cardHeight, 2.5, 2.5, 'S');
    doc.setFillColor(...teamColor);
    doc.roundedRect(margin, cardY, 2.6, cardHeight, 1.2, 1.2, 'F');
    doc.rect(margin + 1.4, cardY, 1.2, cardHeight, 'F');

    drawRank(entry, y, rowHeight);
    drawPlayerPhoto(entry, y, rowHeight);

    const nameSize = entry.rank <= 3 ? (spacious ? 13.5 : 12) : spacious ? 11.5 : 10.5;
    const name = truncate(entry.name || 'Player', playerTextWidth, nameSize, semi);
    setText(nameSize, semi, INK);
    doc.text(
      name,
      playerX,
      y + (entry.rank <= 3 ? (spacious ? 9.6 : 8.2) : spacious ? 7.8 : 6.8)
    );

    const meta = [entry.categoryName, entry.role]
      .filter(Boolean)
      .join('  •  ');
    if (meta) {
      setText(7.5, semi, accent);
      doc.text(
        truncate(meta, playerTextWidth, 7.5, semi),
        playerX,
        y + (entry.rank <= 3 ? (spacious ? 15.8 : 13.6) : spacious ? 13 : 11.4)
      );
    }

    drawTeam(entry, y, rowHeight);

    const price = money(entry.finalPrice);
    const priceSize = fitSize(
      price,
      36,
      entry.rank <= 3 ? (spacious ? 16 : 14) : spacious ? 13 : 12,
      9,
      'bold'
    );
    setText(priceSize, 'bold', medal ? medal.price : accent);
    doc.text(price, priceRight, y + rowHeight / 2 + 1.7, { align: 'right' });

    y += rowHeight;
  };

  drawTableHeader();
  if (model.entries.length === 0) {
    setText(10, 'normal', MUTED);
    doc.text('No players sold yet.', pageWidth / 2, y + 14, { align: 'center' });
  }

  model.entries.forEach((entry) => {
    if (y + rowHeightFor(entry) > footerTop) {
      doc.addPage();
      drawPageBackground();
      drawContinuationHeader();
    }
    drawEntry(entry);
  });

  // ---------- Footer on every page (PowerAuction last) ----------
  const totalPages = doc.internal.getNumberOfPages();
  const generated = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    drawGradient(margin, pageHeight - 11.4, contentWidth, 0.9, FOOTER_STOPS);
    if (assets.powerAuctionLogo?.data) {
      try {
        doc.addImage(
          assets.powerAuctionLogo.data,
          assets.powerAuctionLogo.format || 'PNG',
          margin,
          pageHeight - 9.5,
          5,
          5
        );
      } catch (error) {
        // Footer logo is decorative.
      }
    }
    setText(7, semi, INK_SOFT);
    doc.text('Powered by PowerAuction', margin + 6.5, pageHeight - 5.8);
    setText(7, 'normal', MUTED);
    doc.text(`thepowerauction.com  •  ${generated}`, margin + 47, pageHeight - 5.8);
    doc.text(`Page ${page} of ${totalPages}`, pageWidth - margin, pageHeight - 5.8, {
      align: 'right',
    });
  }

  return doc;
}
