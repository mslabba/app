/**
 * Highest Sold Players PDF export.
 *
 * Uses the team roster's design language: dark header band, summary
 * strip, clean ranked rows and PowerAuction branding last in the
 * footer. Ranking itself lives in lib/highestSoldPlayers.js and is
 * shared with the in-app organiser list.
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
const CARD_BG = [244, 246, 250];
const ROW_ALT = [248, 250, 252];
const HAIRLINE = [226, 232, 240];
const WHITE = [255, 255, 255];

const MEDALS = {
  1: { fill: [217, 164, 32], tint: [255, 248, 220], label: 'GOLD' },
  2: { fill: [148, 163, 184], tint: [241, 245, 249], label: 'SILVER' },
  3: { fill: [180, 83, 9], tint: [255, 247, 237], label: 'BRONZE' },
};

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

  // ---------- Header ----------
  const headerHeight = 36;
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');
  doc.saveGraphicsState();
  doc.rect(0, 0, pageWidth, headerHeight, null);
  doc.clip();
  doc.discardPath();
  doc.setFillColor(...RED);
  doc.triangle(pageWidth - 58, headerHeight, pageWidth, headerHeight, pageWidth, 0, 'F');
  doc.setFillColor(...WHITE);
  doc.setGState(new doc.GState({ opacity: 0.08 }));
  doc.triangle(pageWidth - 78, headerHeight, pageWidth - 58, headerHeight, pageWidth, 0, 'F');
  doc.restoreGraphicsState();
  doc.setFillColor(...RED);
  doc.rect(0, headerHeight, pageWidth, 1.1, 'F');

  const eventLogoWidth = assets.eventLogo?.data ? 18 : 0;
  const titleMaxWidth = contentWidth - eventLogoWidth;
  setText(7.5, 'bold', [248, 113, 133]);
  doc.text('AUCTION RESULTS', margin, 10.5, { charSpace: 0.7 });

  const title = model.title.toUpperCase();
  const titleSize = fitSize(title, titleMaxWidth, 23, 14, 'bold');
  setText(titleSize, 'bold', WHITE);
  doc.text(title, margin, 20.5);

  const eventLine = model.eventDate
    ? `${model.eventName}  •  ${model.eventDate}`
    : model.eventName;
  setText(9.5, 'normal', [203, 213, 225]);
  doc.text(truncate(eventLine, titleMaxWidth, 9.5, 'normal'), margin, 28);

  if (assets.eventLogo?.data) {
    drawLogoTile(assets.eventLogo, pageWidth - margin - 15, 10, 15, 3);
  }

  // ---------- Summary strip ----------
  const summaryY = headerHeight + 6;
  const summaryHeight = 16;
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
  stats.forEach((stat, index) => {
    const x = margin + index * (cardWidth + cardGap);
    doc.setFillColor(...CARD_BG);
    doc.roundedRect(x, summaryY, cardWidth, summaryHeight, 2.5, 2.5, 'F');
    doc.setFillColor(...(index === 1 ? RED : HAIRLINE));
    doc.roundedRect(x, summaryY, cardWidth, 1.1, 0.5, 0.5, 'F');
    setText(6.5, 'bold', MUTED);
    doc.text(stat.label, x + 4, summaryY + 5.5, { charSpace: 0.4 });
    const valueSize = fitSize(stat.value, cardWidth - 8, 13, 8.5, 'bold');
    setText(valueSize, 'bold', INK);
    doc.text(stat.value, x + 4, summaryY + 11.5);
    setText(6.5, 'normal', MUTED);
    doc.text(
      truncate(stat.sub, cardWidth - 8, 6.5, 'normal'),
      x + 4,
      summaryY + 14.8
    );
  });

  // ---------- Ranked table ----------
  const rankX = margin + 2;
  const photoX = margin + 17;
  const playerX = margin + 35;
  const teamX = margin + 98;
  const priceRight = pageWidth - margin - 3;
  const playerTextWidth = teamX - playerX - 4;
  let y = summaryY + summaryHeight + 5;

  const drawTableHeader = () => {
    doc.setFillColor(...INK);
    doc.roundedRect(margin, y, contentWidth, 8, 1.8, 1.8, 'F');
    doc.rect(margin, y + 4, contentWidth, 4, 'F');
    setText(7, 'bold', [203, 213, 225]);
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
    doc.setFillColor(...INK);
    doc.rect(0, 0, pageWidth, 16, 'F');
    doc.setFillColor(...RED);
    doc.rect(0, 16, pageWidth, 1, 'F');
    setText(11, 'bold', WHITE);
    doc.text(truncate(model.title.toUpperCase(), 150, 11, 'bold'), margin, 8);
    setText(7.5, 'normal', [203, 213, 225]);
    doc.text(`${model.eventName}  •  Highest Sold Players (continued)`, margin, 12.5);
    y = 21;
    drawTableHeader();
  };

  const spacious = model.shownCount <= 10;
  const rowHeightFor = (entry) =>
    entry.rank <= 3 ? (spacious ? 21 : 18) : spacious ? 17 : 14.5;

  const drawRank = (entry, rowY, rowHeight) => {
    const medal = MEDALS[entry.rank];
    const centerX = rankX + 6;
    const centerY = rowY + rowHeight / 2;
    if (medal) {
      doc.setFillColor(...medal.fill);
      doc.circle(centerX, centerY - 1, 5.2, 'F');
      doc.setDrawColor(...WHITE);
      doc.setLineWidth(0.5);
      doc.circle(centerX, centerY - 1, 4.1, 'S');
      setText(10, 'bold', WHITE);
      doc.text(String(entry.rank), centerX, centerY + 0.2, { align: 'center' });
      setText(4.8, 'bold', medal.fill);
      doc.text(medal.label, centerX, rowY + rowHeight - 1.6, {
        align: 'center',
        charSpace: 0.3,
      });
      return;
    }
    setText(11, 'bold', MUTED);
    doc.text(String(entry.rank), centerX, centerY + 1.3, { align: 'center' });
  };

  const drawPlayerPhoto = (entry, rowY, rowHeight) => {
    const size = entry.rank <= 3 ? (spacious ? 15 : 13) : spacious ? 12 : 10.5;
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
      return;
    }
    drawInitials(entry.name, photoX, photoY, size, teamColor);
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
      doc.circle(teamX + 2, rowY + rowHeight / 2, 2, 'F');
      textX += 6;
    }

    const available = Math.max(18, priceRight - 38 - textX);
    const teamName = truncate(entry.teamName, available, 9.5, semi);
    setText(9.5, semi, INK_SOFT);
    doc.text(teamName, textX, rowY + rowHeight / 2 + 1.2);
  };

  const drawEntry = (entry, index) => {
    const rowHeight = rowHeightFor(entry);
    const medal = MEDALS[entry.rank];

    if (medal) {
      doc.setFillColor(...medal.tint);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
      doc.setFillColor(...medal.fill);
      doc.rect(margin, y, 1.8, rowHeight, 'F');
    } else if (index % 2 === 1) {
      doc.setFillColor(...ROW_ALT);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    drawRank(entry, y, rowHeight);
    drawPlayerPhoto(entry, y, rowHeight);

    const nameSize = entry.rank <= 3 ? (spacious ? 12.5 : 11.5) : spacious ? 11 : 10.5;
    const name = truncate(entry.name || 'Player', playerTextWidth, nameSize, semi);
    setText(nameSize, semi, INK);
    doc.text(
      name,
      playerX,
      y + (entry.rank <= 3 ? (spacious ? 8.8 : 7.6) : spacious ? 7.4 : 6.4)
    );

    const meta = [entry.categoryName, entry.role]
      .filter(Boolean)
      .join('  •  ');
    if (meta) {
      setText(7.5, 'normal', MUTED);
      doc.text(
        truncate(meta, playerTextWidth, 7.5, 'normal'),
        playerX,
        y + (entry.rank <= 3 ? (spacious ? 14.4 : 12.6) : spacious ? 12.2 : 10.8)
      );
    }

    drawTeam(entry, y, rowHeight);

    const price = money(entry.finalPrice);
    const priceSize = fitSize(
      price,
      36,
      entry.rank <= 3 ? (spacious ? 14 : 13) : spacious ? 12.5 : 11.5,
      9,
      'bold'
    );
    setText(priceSize, 'bold', entry.rank === 1 ? RED : INK);
    doc.text(price, priceRight, y + rowHeight / 2 + 1.5, { align: 'right' });

    y += rowHeight;
  };

  drawTableHeader();
  if (model.entries.length === 0) {
    setText(10, 'normal', MUTED);
    doc.text('No players sold yet.', pageWidth / 2, y + 14, { align: 'center' });
  }

  model.entries.forEach((entry, index) => {
    if (y + rowHeightFor(entry) > footerTop) {
      doc.addPage();
      drawContinuationHeader();
    }
    drawEntry(entry, index);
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
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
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
