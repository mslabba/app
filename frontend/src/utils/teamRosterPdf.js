/**
 * Team roster PDF export — modern redesign (20 Dec 2026), ordering
 * and branding refinements same day.
 *
 * A print-ready A4 roster a team owner can proudly share after the
 * auction: dark header band led by the team logo beside the team
 * name, a squad summary strip (players, spent, purse remaining,
 * budget), then the squad grouped by category — highest base price
 * category first, players by base price descending inside each group
 * (one flat base-price-ordered list when the event has no
 * categories) — with photo, serial number, role, contact, custom
 * registration fields, base price and sold price. PowerAuction
 * branding sits last, in the footer.
 *
 * Why a separate module: this file has no asset imports (fonts and
 * images arrive as data from the caller), so it can be unit-tested
 * and driven from Node to generate the design sample. The browser
 * wrapper in pdfGenerator.js loads the fonts/logos/photos and saves.
 *
 * Fonts: jsPDF's built-in Helvetica has no ₹ glyph (it rendered as a
 * stray superscript in the old export), so the caller passes Plus
 * Jakarta Sans TTFs (already bundled for the landing page, includes
 * ₹). Without fonts we fall back to Helvetica + "Rs." so the export
 * still works offline.
 */

import { jsPDF } from 'jspdf';
import { describeExtraFields } from '../lib/registrationFormConfig.js';
import { formatSerialNumber } from './serialNumber.js';

const INK = [10, 15, 30]; // header band / headings
const INK_SOFT = [30, 41, 59];
const MUTED = [100, 116, 139];
const FAINT = [148, 163, 184];
const RED = [225, 29, 46]; // PowerAuction red
const GOLD = [217, 164, 32];
const CARD_BG = [244, 246, 250];
const ROW_ALT = [248, 250, 252];
const HAIRLINE = [226, 232, 240];
const WHITE = [255, 255, 255];

/**
 * Format a rupee amount with Indian (lakh) comma grouping:
 * 125000 -> "₹1,25,000", 10000000 -> "₹1,00,00,000".
 */
export function formatINR(amount, symbol = '₹') {
  const value = Number(amount) || 0;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const hasPaise = Math.round(abs * 100) % 100 !== 0;
  const fixed = hasPaise ? abs.toFixed(2) : String(Math.round(abs));
  const [intPart, decPart] = fixed.split('.');
  let grouped;
  if (intPart.length <= 3) {
    grouped = intPart;
  } else {
    const last3 = intPart.slice(-3);
    let rest = intPart.slice(0, -3);
    const parts = [];
    while (rest.length > 2) {
      parts.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest) parts.unshift(rest);
    grouped = [...parts, last3].join(',');
  }
  return `${sign}${symbol}${grouped}${decPart ? `.${decPart}` : ''}`;
}

const parseHexColor = (hex, fallback) => {
  if (typeof hex !== 'string') return fallback;
  const match = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!match) return fallback;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Price the roster reports for a player (same rule as the old export). */
const playerPrice = (player) => player.sold_price || player.base_price || 0;

const resolveCategory = (player, categories) => {
  const byId = categories.find((c) => c.id === player.category_id);
  if (byId) return byId;
  const rawName = player.registration_category || player.category_name;
  if (rawName) {
    const byName = categories.find(
      (c) => c.id === rawName || c.name?.toLowerCase() === String(rawName).toLowerCase()
    );
    if (byName) return byName;
    return { id: `name:${rawName}`, name: rawName, color: '#64748b' };
  }
  return null;
};

/**
 * Shape team/players/categories/event into the roster model the PDF
 * draws: category groups ordered by base price descending (highest
 * first — a category ranks by the highest base price attached to it:
 * its configured base price or its priciest player's base price,
 * whichever is higher, so hand-set player base prices can lift a
 * category; ties keep the configured order), players by base price
 * descending inside each group (sold price descending as tiebreak),
 * uncategorised players last in their own group (the old export
 * silently dropped players whose category id was not in the list),
 * summary totals, and each player's custom registration fields
 * (issue #68: the Excel export had them, the PDF did not; the data
 * is already on the player objects at generation time, so no backend
 * work needed). With no categories at all, `hasCategories` is false
 * and the single group is one flat base-price-ordered list.
 */
export function buildRosterModel(team, players, categories, event) {
  const safePlayers = Array.isArray(players) ? players : [];
  const safeCategories = Array.isArray(categories) ? categories : [];

  const groupsByKey = new Map();
  safeCategories.forEach((category) => {
    groupsByKey.set(category.id, { category, players: [] });
  });

  const enriched = safePlayers.map((player) => {
    const category = resolveCategory(player, safeCategories);
    const customFields = describeExtraFields(event, player.extra_fields)
      .filter(({ value }) => value !== '' && value !== null && value !== undefined)
      .filter(({ value }) => !(typeof value === 'string' && value.startsWith('data:')))
      .map(({ label, value }) => ({ label, value: String(value) }));
    return {
      ...player,
      category,
      price: playerPrice(player),
      basePrice: Number(player.base_price) || 0,
      serial: formatSerialNumber(player.serial_number),
      customFields,
      isIcon: /icon/i.test(category?.name || ''),
      isCaptain: Boolean(player.is_captain || player.captain),
    };
  });

  enriched.forEach((player) => {
    const key = player.category ? player.category.id : 'uncategorised';
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        category: player.category || { id: 'uncategorised', name: 'Uncategorised', color: '#64748b' },
        players: [],
      });
    }
    groupsByKey.get(key).players.push(player);
  });

  const groups = [...groupsByKey.values()]
    .filter((group) => group.players.length > 0)
    .map((group) => {
      const sorted = [...group.players].sort(
        (a, b) =>
          b.basePrice - a.basePrice ||
          b.price - a.price ||
          String(a.name).localeCompare(String(b.name))
      );
      return {
        ...group,
        players: sorted,
        subtotal: sorted.reduce((sum, p) => sum + p.price, 0),
        // Ordering key: highest base price attached to the category —
        // its configured base price or its priciest player's.
        basePrice: Math.max(
          Number(group.category.base_price) || 0,
          ...sorted.map((p) => p.basePrice)
        ),
        isUncategorised: group.category.id === 'uncategorised',
      };
    })
    // Highest base price category first; uncategorised always last.
    // Array.prototype.sort is stable, so equal base prices keep the
    // configured category order.
    .sort(
      (a, b) =>
        Number(a.isUncategorised) - Number(b.isUncategorised) ||
        b.basePrice - a.basePrice
    );

  const totalSpent = enriched.reduce((sum, p) => sum + p.price, 0);
  const budget = Number(team?.budget) || 0;
  const remaining =
    team?.remaining !== null && team?.remaining !== undefined
      ? Number(team.remaining) || 0
      : budget - totalSpent;
  const topPrice = enriched.reduce((max, p) => Math.max(max, p.price), 0);

  return {
    teamName: team?.name || 'Team',
    teamColor: parseHexColor(team?.color, RED),
    eventName: event?.name || 'Auction Event',
    eventDate: event?.date || event?.event_date || event?.auction_date || '',
    groups,
    // False when no player belongs to a real category: the roster is
    // then one flat list ordered by player base price, no group band.
    hasCategories: groups.some((group) => !group.isUncategorised),
    playerCount: enriched.length,
    maxSquadSize: team?.max_squad_size || null,
    budget,
    totalSpent,
    remaining,
    topPrice,
  };
}

const initialsOf = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

/**
 * Build the roster PDF document. `assets` carries everything the
 * browser/Node caller loaded:
 *   fonts: { regular, semibold, bold } base64 TTFs (optional)
 *   powerAuctionLogo / teamLogo / eventLogo: { data, format, width, height }
 *   playerPhotos: { [playerId]: { data, format } } (square-cropped)
 */
export function buildTeamRosterDoc(team, players, categories, event, assets = {}) {
  const model = buildRosterModel(team, players, categories, event);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const accent = model.teamColor;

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
    doc.setFont(font, style);
    doc.setFontSize(size);
    if (doc.getTextWidth(text) <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
  };

  const drawLogoTile = (image, x, y, size, radius = 3) => {
    doc.setFillColor(...WHITE);
    doc.roundedRect(x, y, size, size, radius, radius, 'F');
    if (!image?.data) return;
    const pad = size * 0.12;
    const box = size - pad * 2;
    const ratio = image.width && image.height ? image.width / image.height : 1;
    const w = ratio >= 1 ? box : box * ratio;
    const h = ratio >= 1 ? box / ratio : box;
    try {
      doc.addImage(image.data, image.format || 'PNG', x + (size - w) / 2, y + (size - h) / 2, w, h);
    } catch (e) {
      // A broken logo must never break the export.
    }
  };

  // Team mark beside the team name: the team logo, or an initials
  // avatar in the team colour when the team has no logo.
  const drawTeamMark = (x, y, size, radius = 3) => {
    if (assets.teamLogo?.data) {
      drawLogoTile(assets.teamLogo, x, y, size, radius);
      return;
    }
    doc.setFillColor(...accent);
    doc.roundedRect(x, y, size, size, radius, radius, 'F');
    setText(size * 0.8, 'bold', WHITE);
    doc.text(initialsOf(model.teamName), x + size / 2, y + size * 0.66, { align: 'center' });
  };

  // ---------- Header band (page 1) ----------
  const headerHeight = 34;
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');
  // Diagonal accent slash, clipped to the band.
  doc.saveGraphicsState();
  doc.rect(0, 0, pageWidth, headerHeight, null);
  doc.clip();
  doc.discardPath();
  doc.setFillColor(...accent);
  doc.triangle(pageWidth - 58, headerHeight, pageWidth, headerHeight, pageWidth, 0, 'F');
  doc.setFillColor(255, 255, 255);
  doc.setGState(new doc.GState({ opacity: 0.08 }));
  doc.triangle(pageWidth - 78, headerHeight, pageWidth - 58, headerHeight, pageWidth, 0, 'F');
  doc.restoreGraphicsState();
  doc.setFillColor(...accent);
  doc.rect(0, headerHeight, pageWidth, 1.1, 'F');

  // Team logo leads the header, beside the team name. PowerAuction
  // branding comes last, in the footer.
  const teamMarkSize = 22;
  drawTeamMark(margin, (headerHeight - teamMarkSize) / 2, teamMarkSize, 4);

  const titleX = margin + teamMarkSize + 5;
  const rightTilesWidth = (assets.eventLogo?.data ? 15 : 0) + 6;
  const titleMaxWidth = pageWidth - margin - rightTilesWidth - titleX;

  setText(7.5, 'bold', [248, 113, 133]);
  doc.text('TEAM ROSTER', titleX, 11.5, { charSpace: 0.6 });

  const teamNameSize = fitSize(model.teamName.toUpperCase(), titleMaxWidth, 24, 13, 'bold');
  setText(teamNameSize, 'bold', WHITE);
  doc.text(model.teamName.toUpperCase(), titleX, 21);

  const eventLine = model.eventDate
    ? `${model.eventName}  •  ${model.eventDate}`
    : model.eventName;
  setText(9, 'normal', [203, 213, 225]);
  doc.text(truncate(eventLine, titleMaxWidth, 9, 'normal'), titleX, 27.5);

  // Event logo on the right of the band.
  if (assets.eventLogo?.data) {
    drawLogoTile(assets.eventLogo, pageWidth - margin - 15, 9.5, 15, 3);
  }

  // ---------- Summary strip ----------
  const summaryY = headerHeight + 6;
  const summaryHeight = 16;
  const stats = [
    {
      label: 'SQUAD',
      value: model.maxSquadSize
        ? `${model.playerCount} / ${model.maxSquadSize}`
        : String(model.playerCount),
      sub: model.playerCount === 1 ? 'player bought' : 'players bought',
    },
    { label: 'TOTAL SPENT', value: money(model.totalSpent), sub: 'at the auction' },
    { label: 'PURSE REMAINING', value: money(model.remaining), sub: 'still in hand' },
    { label: 'TEAM BUDGET', value: money(model.budget), sub: 'starting purse' },
  ];
  const cardGap = 3;
  const cardWidth = (contentWidth - cardGap * (stats.length - 1)) / stats.length;
  stats.forEach((stat, i) => {
    const x = margin + i * (cardWidth + cardGap);
    doc.setFillColor(...CARD_BG);
    doc.roundedRect(x, summaryY, cardWidth, summaryHeight, 2.5, 2.5, 'F');
    doc.setFillColor(...(i === 1 ? accent : HAIRLINE));
    doc.roundedRect(x, summaryY, cardWidth, 1.1, 0.5, 0.5, 'F');
    setText(6.5, 'bold', MUTED);
    doc.text(stat.label, x + 4, summaryY + 5.5, { charSpace: 0.4 });
    const valueSize = fitSize(stat.value, cardWidth - 8, 13, 9, 'bold');
    setText(valueSize, 'bold', INK);
    doc.text(stat.value, x + 4, summaryY + 11.5);
    setText(6.5, 'normal', MUTED);
    doc.text(stat.sub, x + 4, summaryY + 14.8);
  });

  // ---------- Table ----------
  const colSerialX = margin + 2;
  const colPhotoX = margin + 15;
  const colPlayerX = margin + 28;
  const colBaseRight = pageWidth - margin - 30;
  const colSoldRight = pageWidth - margin - 3;
  const playerTextWidth = colBaseRight - colPlayerX - 34;
  const footerTop = pageHeight - 13;

  let y = summaryY + summaryHeight + 5;

  const drawTableHeader = () => {
    doc.setFillColor(...INK);
    doc.roundedRect(margin, y, contentWidth, 8, 1.8, 1.8, 'F');
    doc.rect(margin, y + 4, contentWidth, 4, 'F');
    setText(7, 'bold', [203, 213, 225]);
    doc.text('SERIAL', colSerialX, y + 5.3, { charSpace: 0.4 });
    doc.text('PLAYER', colPhotoX, y + 5.3, { charSpace: 0.4 });
    doc.text('BASE PRICE', colBaseRight, y + 5.3, { align: 'right', charSpace: 0.4 });
    doc.text('SOLD PRICE', colSoldRight, y + 5.3, { align: 'right', charSpace: 0.4 });
    y += 8;
  };

  const drawContinuationHeader = () => {
    doc.setFillColor(...INK);
    doc.rect(0, 0, pageWidth, 16, 'F');
    doc.setFillColor(...accent);
    doc.rect(0, 16, pageWidth, 1, 'F');
    drawTeamMark(margin, 3.5, 9, 2);
    setText(11, 'bold', WHITE);
    doc.text(truncate(model.teamName.toUpperCase(), 120, 11, 'bold'), margin + 12, 8);
    setText(7.5, 'normal', [203, 213, 225]);
    doc.text(`${model.eventName}  •  Team Roster (continued)`, margin + 12, 12.5);
    y = 21;
    drawTableHeader();
  };

  const drawGroupBand = (group, continued = false) => {
    const color = parseHexColor(group.category.color, INK_SOFT);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 7, 'F');
    doc.setFillColor(...color);
    doc.rect(margin, y, 1.6, 7, 'F');
    setText(8, 'bold', INK);
    const label = `${group.category.name}${continued ? ' (continued)' : ''}`;
    doc.text(label.toUpperCase(), margin + 4.5, y + 4.8, { charSpace: 0.5 });
    const labelWidth = doc.getTextWidth(label.toUpperCase()) + label.length * 0.5;
    setText(7, 'normal', MUTED);
    doc.text(
      `${group.players.length} ${group.players.length === 1 ? 'player' : 'players'}`,
      margin + 8 + labelWidth,
      y + 4.8
    );
    setText(8, semi, INK_SOFT);
    doc.text(money(group.subtotal), colSoldRight, y + 4.8, { align: 'right' });
    y += 7;
  };

  const pill = (text, x, baselineY, bg, fg) => {
    setText(5.5, 'bold', fg);
    const w = doc.getTextWidth(text) + 4;
    doc.setFillColor(...bg);
    doc.roundedRect(x, baselineY - 3.1, w, 4, 2, 2, 'F');
    doc.text(text, x + 2, baselineY);
    return w;
  };

  const playerRowHeight = (player) => {
    const customLines = player.customFields.reduce((sum, field) => {
      const text = `${field.label}: ${field.value}`;
      return sum + doc.splitTextToSize(text, playerTextWidth + 30).length;
    }, 0);
    return Math.max(12.5, 12.5 + customLines * 3.2);
  };

  const drawPlayerRow = (player, index) => {
    const rowHeight = playerRowHeight(player);
    if (index % 2 === 1) {
      doc.setFillColor(...ROW_ALT);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    // Serial
    setText(9, 'bold', MUTED);
    doc.text(player.serial || '—', colSerialX + 1, y + 7.6);

    // Photo (rounded) or initials avatar
    const photoSize = 9.5;
    const photoY = y + (Math.min(rowHeight, 14) - photoSize) / 2;
    const photo = assets.playerPhotos?.[player.id];
    if (photo?.data) {
      doc.saveGraphicsState();
      doc.roundedRect(colPhotoX, photoY, photoSize, photoSize, 2, 2, null);
      doc.clip();
      doc.discardPath();
      try {
        doc.addImage(photo.data, photo.format || 'JPEG', colPhotoX, photoY, photoSize, photoSize);
      } catch (e) {
        // fall through to avatar below by painting over
        doc.setFillColor(...accent);
        doc.rect(colPhotoX, photoY, photoSize, photoSize, 'F');
      }
      doc.restoreGraphicsState();
    } else {
      doc.setFillColor(...accent);
      doc.roundedRect(colPhotoX, photoY, photoSize, photoSize, 2, 2, 'F');
      setText(8, 'bold', WHITE);
      doc.text(initialsOf(player.name), colPhotoX + photoSize / 2, photoY + 6.3, { align: 'center' });
    }

    // Name + markers
    const name = truncate(player.name || 'Player', playerTextWidth, 10, semi);
    setText(10, semi, INK);
    doc.text(name, colPlayerX, y + 5.6);
    let pillX = colPlayerX + doc.getTextWidth(name) + 3;
    if (player.isCaptain) {
      pillX += pill('CAPTAIN', pillX, y + 5.6, INK, WHITE) + 2;
    }
    if (player.isIcon) {
      pillX += pill('ICON', pillX, y + 5.6, GOLD, WHITE) + 2;
    }
    if (model.topPrice > 0 && player.price === model.topPrice && model.playerCount > 1) {
      pill('TOP BUY', pillX, y + 5.6, accent, WHITE);
    }

    // Meta line: role • age • contact (fields the old export showed)
    const metaParts = [];
    if (player.position) metaParts.push(player.position);
    else if (player.specialty) metaParts.push(player.specialty);
    if (player.age) metaParts.push(`Age ${player.age}`);
    if (player.contact_number) metaParts.push(player.contact_number);
    if (metaParts.length > 0) {
      setText(7, 'normal', MUTED);
      doc.text(truncate(metaParts.join('  •  '), playerTextWidth + 30, 7, 'normal'), colPlayerX, y + 9.8);
    }

    // Custom registration fields (issue #68)
    let customY = y + 13.4;
    player.customFields.forEach((field) => {
      const lines = doc.splitTextToSize(
        `${field.label}: ${field.value}`,
        playerTextWidth + 30
      );
      setText(6.5, 'normal', MUTED);
      lines.forEach((line) => {
        doc.text(line, colPlayerX, customY);
        customY += 3.2;
      });
    });

    // Prices
    setText(9, 'normal', MUTED);
    doc.text(player.base_price ? money(player.base_price) : '—', colBaseRight, y + 7.6, {
      align: 'right',
    });
    setText(10.5, 'bold', INK);
    doc.text(player.price ? money(player.price) : '—', colSoldRight, y + 7.6, {
      align: 'right',
    });

    y += rowHeight;
  };

  drawTableHeader();

  if (model.playerCount === 0) {
    setText(10, 'normal', MUTED);
    doc.text('No players bought yet.', pageWidth / 2, y + 14, { align: 'center' });
  }

  // With categories, each group gets its band; without, the squad is
  // one flat list ordered by player base price, no band.
  model.groups.forEach((group) => {
    // Keep the band with at least its first row.
    if (model.hasCategories && y + 7 + 12.5 > footerTop) {
      doc.addPage();
      drawContinuationHeader();
    }
    if (model.hasCategories) drawGroupBand(group);
    group.players.forEach((player, index) => {
      if (y + playerRowHeight(player) > footerTop) {
        doc.addPage();
        drawContinuationHeader();
        if (model.hasCategories) drawGroupBand(group, true);
      }
      drawPlayerRow(player, index);
    });
  });

  // ---------- Footer on every page (PowerAuction comes last) ----------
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
      } catch (e) {
        // footer logo is decorative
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
