import jsPDF from 'jspdf';
import { buildTeamRosterDoc } from './teamRosterPdf';
import { buildHighestSoldPlayersDoc } from './highestSoldPlayersPdf';
import {
  buildTeamPosterDoc,
  buildTeamPosterModel,
  drawTeamPosterCanvas,
} from './teamPoster';
import { rankHighestSoldPlayers } from '../lib/highestSoldPlayers';
import { convertGoogleDriveUrl } from './imageUtils';

/**
 * Load an image and convert it to base64 data URL
 * @param {string} url - Image URL
 * @returns {Promise<string>} Base64 data URL
 */
const loadImage = (url) => {
  return new Promise((resolve, reject) => {
    if (!url) {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'Anonymous';

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };

    img.onerror = () => resolve(null);
    img.src = url;
  });
};

/**
 * Load an image as a PDF-ready asset. Logos keep transparency (PNG);
 * player photos are centre-cropped square (JPEG) so faces are not
 * stretched. With `maxSize`, the image is downscaled to fit that
 * longest side (poster photos are cover-cropped by the renderer, so
 * they keep their natural aspect). Resolves null on any failure —
 * the exports draw an initials avatar instead.
 */
const loadImageAsset = (url, { square = false, maxSize = null, format = null } = {}) => {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (square) {
          const size = Math.min(img.width, img.height, 320);
          canvas.width = size;
          canvas.height = size;
          const side = Math.min(img.width, img.height);
          ctx.drawImage(
            img,
            (img.width - side) / 2,
            (img.height - side) / 2,
            side,
            side,
            0,
            0,
            size,
            size
          );
          resolve({ data: canvas.toDataURL('image/jpeg', 0.85), format: 'JPEG', width: size, height: size });
        } else {
          const scale = maxSize
            ? Math.min(1, maxSize / Math.max(img.width, img.height))
            : 1;
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const useJpeg = format === 'JPEG';
          resolve({
            data: useJpeg
              ? canvas.toDataURL('image/jpeg', 0.87)
              : canvas.toDataURL('image/png'),
            format: useJpeg ? 'JPEG' : 'PNG',
            width: canvas.width,
            height: canvas.height,
          });
        }
      } catch (e) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
};

/**
 * Plus Jakarta Sans TTFs (already bundled for the landing page) as
 * base64 for jsPDF. The built-in Helvetica has no ₹ glyph, which is
 * why prices rendered garbled in the old roster. Cached after the
 * first export; resolves null on failure (export falls back to
 * Helvetica + "Rs.").
 */
let rosterFontsPromise = null;
const loadRosterFonts = () => {
  if (!rosterFontsPromise) {
    rosterFontsPromise = (async () => {
      const toBase64 = async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`font fetch ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
      };
      const [regular, semibold, bold] = await Promise.all([
        import('../marketing/landing/fonts/43adbc7c773ef89f.ttf'),
        import('../marketing/landing/fonts/0ee86126fb55b4c6.ttf'),
        import('../marketing/landing/fonts/cbf4f5937e04d9a0.ttf'),
      ]);
      const [regularB64, semiboldB64, boldB64] = await Promise.all([
        toBase64(regular.default),
        toBase64(semibold.default),
        toBase64(bold.default),
      ]);
      return { regular: regularB64, semibold: semiboldB64, bold: boldB64 };
    })().catch(() => null);
  }
  return rosterFontsPromise;
};

/**
 * Generate a PDF document for team player roster.
 * Modern design lives in teamRosterPdf.js; this wrapper loads the
 * fonts, logos and player photos in the browser and saves the file.
 * @param {Object} team - Team object with name, budget, etc.
 * @param {Array} players - Array of player objects
 * @param {Array} categories - Array of category objects
 * @param {Object} event - Event object with event details
 */
export const generateTeamRosterPDF = async (team, players, categories, event) => {
  const [fonts, powerAuctionLogo, teamLogo, eventLogo] = await Promise.all([
    loadRosterFonts(),
    // Exact brand master (same file as ~/workspace/your_files/powerauction-brand).
    loadImageAsset('/images/powerauction-logo.png'),
    loadImageAsset(team.logo_url),
    loadImageAsset(event?.logo_url),
  ]);

  const playerPhotos = {};
  await Promise.all(
    (players || []).map(async (player) => {
      if (player.photo_url) {
        const photo = await loadImageAsset(player.photo_url, { square: true });
        if (photo) playerPhotos[player.id] = photo;
      }
    })
  );

  const doc = buildTeamRosterDoc(team, players, categories, event, {
    fonts,
    powerAuctionLogo,
    teamLogo,
    eventLogo,
    playerPhotos,
  });

  const fileName = `${team.name.replace(/[^a-z0-9]/gi, '_')}_Roster_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
};

/**
 * Generate the Highest Sold Players PDF for an event.
 * Ranking and design live in lib/highestSoldPlayers.js and
 * utils/highestSoldPlayersPdf.js; this wrapper loads only the
 * shown players' photos and represented teams' logos.
 */
export const generateHighestSoldPlayersPDF = async (
  players,
  teams,
  categories,
  event,
  limit = '10'
) => {
  const entries = rankHighestSoldPlayers(players, teams, categories, limit);
  const [fonts, powerAuctionLogo, eventLogo] = await Promise.all([
    loadRosterFonts(),
    loadImageAsset('/images/powerauction-logo.png'),
    loadImageAsset(convertGoogleDriveUrl(event?.logo_url)),
  ]);

  const playerPhotos = {};
  await Promise.all(
    entries.map(async (entry) => {
      if (!entry.photoUrl) return;
      const photo = await loadImageAsset(convertGoogleDriveUrl(entry.photoUrl), {
        square: true,
      });
      if (photo) playerPhotos[entry.id] = photo;
    })
  );

  const teamLogos = {};
  const representedTeams = new Map();
  entries.forEach((entry) => {
    if (entry.teamId && entry.teamLogoUrl) {
      representedTeams.set(entry.teamId, entry.teamLogoUrl);
    }
  });
  await Promise.all(
    [...representedTeams.entries()].map(async ([teamId, logoUrl]) => {
      const logo = await loadImageAsset(convertGoogleDriveUrl(logoUrl));
      if (logo) teamLogos[teamId] = logo;
    })
  );

  const doc = buildHighestSoldPlayersDoc(players, teams, categories, event, {
    fonts,
    powerAuctionLogo,
    eventLogo,
    playerPhotos,
    teamLogos,
    limit,
  });

  const eventName = (event?.name || 'Auction_Event').replace(/[^a-z0-9]/gi, '_');
  const limitName = limit === 'all' ? 'All' : `Top_${limit}`;
  const fileName = `${eventName}_${limitName}_Highest_Sold_Players_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
};

/**
 * Load the assets both team-poster exports share: fonts, logos and
 * player photos (natural aspect, capped size — the poster renderer
 * cover-crops them into their cells).
 */
const loadTeamPosterAssets = async (team, players, event) => {
  const [fonts, powerAuctionLogo, teamLogo, eventLogo] = await Promise.all([
    loadRosterFonts(),
    loadImageAsset('/images/powerauction-logo.png'),
    loadImageAsset(convertGoogleDriveUrl(team.logo_url)),
    loadImageAsset(convertGoogleDriveUrl(event?.logo_url)),
  ]);
  const playerPhotos = {};
  await Promise.all(
    (players || []).map(async (player) => {
      if (player.photo_url) {
        const photo = await loadImageAsset(convertGoogleDriveUrl(player.photo_url), {
          maxSize: 480,
          format: 'JPEG',
        });
        if (photo) playerPhotos[player.id] = photo;
      }
    })
  );
  return { fonts, powerAuctionLogo, teamLogo, eventLogo, playerPhotos };
};

/**
 * Generate the shareable team poster PDF — photos and names only,
 * no bid amounts. Design lives in teamPoster.js.
 */
export const generateTeamPosterPDF = async (team, players, categories, event) => {
  const assets = await loadTeamPosterAssets(team, players, event);
  const doc = buildTeamPosterDoc(team, players, categories, event, assets);
  const fileName = `${team.name.replace(/[^a-z0-9]/gi, '_')}_Team_Poster_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
};

/** Load an image element for canvas drawing; null on any failure. */
const loadImageElement = (url) =>
  new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });

/**
 * Register Plus Jakarta Sans (already bundled) for canvas drawing.
 * Resolves the font family to use; falls back to a system sans.
 */
let posterFontPromise = null;
const loadPosterFontFamily = () => {
  if (!posterFontPromise) {
    posterFontPromise = (async () => {
      const [regular, semibold, bold] = await Promise.all([
        import('../marketing/landing/fonts/43adbc7c773ef89f.ttf'),
        import('../marketing/landing/fonts/0ee86126fb55b4c6.ttf'),
        import('../marketing/landing/fonts/cbf4f5937e04d9a0.ttf'),
      ]);
      const faces = [
        new FontFace('PlusJakartaSansPoster', `url(${regular.default})`, { weight: '400' }),
        new FontFace('PlusJakartaSansPoster', `url(${semibold.default})`, { weight: '600' }),
        new FontFace('PlusJakartaSansPoster', `url(${bold.default})`, { weight: '700' }),
      ];
      await Promise.all(faces.map((face) => face.load()));
      faces.forEach((face) => document.fonts.add(face));
      return 'PlusJakartaSansPoster';
    })().catch(() => 'sans-serif');
  }
  return posterFontPromise;
};

/**
 * Generate the shareable team poster as a PNG image (1600x2000,
 * 4:5 portrait) for WhatsApp sharing among the team. Same design
 * and model as the poster PDF; drawn on canvas in teamPoster.js.
 */
export const generateTeamPosterPNG = async (team, players, categories, event) => {
  const [fontFamily, powerAuctionLogo, teamLogo, eventLogo] = await Promise.all([
    loadPosterFontFamily(),
    loadImageElement('/images/powerauction-logo.png'),
    loadImageElement(convertGoogleDriveUrl(team.logo_url)),
    loadImageElement(convertGoogleDriveUrl(event?.logo_url)),
  ]);
  const playerPhotos = {};
  await Promise.all(
    (players || []).map(async (player) => {
      if (player.photo_url) {
        const photo = await loadImageElement(convertGoogleDriveUrl(player.photo_url));
        if (photo) playerPhotos[player.id] = photo;
      }
    })
  );

  const model = buildTeamPosterModel(team, players, categories, event);
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 2000;
  drawTeamPosterCanvas(canvas, model, {
    fontFamily,
    powerAuctionLogo,
    teamLogo,
    eventLogo,
    playerPhotos,
  });

  const fileName = `${team.name.replace(/[^a-z0-9]/gi, '_')}_Team_Poster_${new Date().toISOString().split('T')[0]}.png`;
  await new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        URL.revokeObjectURL(url);
      }
      resolve();
    }, 'image/png');
  });
};

/**
 * Generate a PDF document for player registrations
 * Includes player name, email, and mobile number
 * @param {Array} registrations - Array of registration objects
 * @param {Object} event - Event object with event details
 * @param {string} statusFilter - Filter by status (pending, approved, rejected, or 'all')
 */
export const generateRegistrationsPDF = async (registrations, event, statusFilter = 'all') => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  let yPosition = margin;

  // Load logos
  const powerAuctionLogo = await loadImage('/images/sports/logo-final.png');
  const eventLogo = await loadImage(event?.logo_url);

  // Helper function to check if we need a new page
  const checkNewPage = (requiredSpace = 10) => {
    if (yPosition + requiredSpace > pageHeight - margin) {
      doc.addPage();
      yPosition = margin;
      return true;
    }
    return false;
  };

  // Filter registrations by status
  let filteredRegistrations = registrations;
  if (statusFilter !== 'all') {
    filteredRegistrations = registrations.filter(reg => reg.status === statusFilter);
  }

  // PowerAuction Logo and Branding Header
  const powerLogoSize = 20;
  if (powerAuctionLogo) {
    try {
      doc.addImage(powerAuctionLogo, 'PNG', margin, yPosition, powerLogoSize, powerLogoSize);
    } catch (e) {
      console.error('Failed to add PowerAuction logo:', e);
    }
  }

  // PowerAuction Text Branding (centered)
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('Power', pageWidth / 2 - 12, yPosition + 10, { align: 'right' });

  doc.setTextColor(220, 38, 38); // Red color
  doc.text('Auction', pageWidth / 2 - 12, yPosition + 10, { align: 'left' });

  yPosition += 14;
  doc.setFontSize(8);
  doc.setTextColor(100, 100, 100);
  doc.setFont('helvetica', 'normal');
  doc.text('Powered by Turgut', pageWidth / 2, yPosition, { align: 'center' });
  yPosition += 8;

  // Separator line
  doc.setDrawColor(103, 126, 234);
  doc.setLineWidth(1);
  doc.line(margin, yPosition, pageWidth - margin, yPosition);
  yPosition += 8;

  // Header with Event Logo
  const logoSize = 20;
  if (eventLogo) {
    try {
      doc.addImage(eventLogo, 'JPEG', pageWidth / 2 - logoSize / 2, yPosition, logoSize, logoSize);
      yPosition += logoSize + 5;
    } catch (e) {
      console.error('Failed to add event logo:', e);
    }
  }

  // Event Title
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text(event?.name || 'Auction Event', pageWidth / 2, yPosition, { align: 'center' });
  yPosition += 8;

  // Subtitle
  doc.setFontSize(14);
  doc.setTextColor(100, 100, 100);
  const statusTitle = statusFilter === 'all' ? 'All Registrations' :
    statusFilter === 'pending_approval' ? 'Pending Registrations' :
      statusFilter === 'approved' ? 'Approved Registrations' :
        statusFilter === 'rejected' ? 'Rejected Registrations' : 'Registrations';
  doc.text(statusTitle, pageWidth / 2, yPosition, { align: 'center' });
  yPosition += 10;

  // Summary Box
  doc.setDrawColor(200, 200, 200);
  doc.setFillColor(245, 245, 245);
  doc.roundedRect(margin, yPosition, pageWidth - 2 * margin, 15, 3, 3, 'FD');

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  doc.text(`Total Registrations: ${filteredRegistrations.length}`, margin + 5, yPosition + 7);

  const date = new Date().toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  doc.text(`Generated: ${date}`, pageWidth - margin - 5, yPosition + 7, { align: 'right' });

  yPosition += 20;

  // Table Header
  checkNewPage(30);
  doc.setFillColor(103, 126, 234);
  doc.rect(margin, yPosition, pageWidth - 2 * margin, 10, 'F');

  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');

  const col1X = margin + 5;
  const col2X = margin + 15;
  const col3X = margin + 70;
  const col4X = margin + 125;

  doc.text('#', col1X, yPosition + 6.5);
  doc.text('Player Name', col2X, yPosition + 6.5);
  doc.text('Email', col3X, yPosition + 6.5);
  doc.text('Mobile Number', col4X, yPosition + 6.5);

  yPosition += 10;

  // Table Rows
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  filteredRegistrations.forEach((registration, index) => {
    checkNewPage(12);

    // Alternating row colors
    if (index % 2 === 0) {
      doc.setFillColor(250, 250, 250);
    } else {
      doc.setFillColor(255, 255, 255);
    }
    doc.rect(margin, yPosition, pageWidth - 2 * margin, 10, 'F');

    // Row border
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.1);
    doc.line(margin, yPosition, pageWidth - margin, yPosition);

    // Serial number
    doc.setFont('helvetica', 'bold');
    doc.text((index + 1).toString(), col1X, yPosition + 6.5);

    // Player name
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    const name = registration.name || registration.player_name || 'N/A';
    doc.text(name.substring(0, 25), col2X, yPosition + 6.5);

    // Email
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    const email = registration.email || 'N/A';
    doc.text(email.substring(0, 30), col3X, yPosition + 6.5);

    // Mobile number
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 120, 0);
    const mobile = registration.mobile || registration.mobile_number || registration.contact_number || 'N/A';
    doc.text(mobile, col4X, yPosition + 6.5);

    yPosition += 10;
  });

  // Final border
  doc.setDrawColor(220, 220, 220);
  doc.line(margin, yPosition, pageWidth - margin, yPosition);

  // Footer with PowerAuction Branding
  yPosition = pageHeight - 20;

  // Separator line
  doc.setDrawColor(103, 126, 234);
  doc.setLineWidth(0.5);
  doc.line(margin, yPosition, pageWidth - margin, yPosition);
  yPosition += 5;

  // PowerAuction branding
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('Power', pageWidth / 2 - 8, yPosition, { align: 'right' });
  doc.setTextColor(220, 38, 38);
  doc.text('Auction', pageWidth / 2 - 8, yPosition, { align: 'left' });

  yPosition += 4;
  doc.setFontSize(7);
  doc.setTextColor(120, 120, 120);
  doc.setFont('helvetica', 'normal');
  doc.text('Powered by Turgut', pageWidth / 2, yPosition, { align: 'center' });

  yPosition += 4;
  doc.setFontSize(7);
  doc.setTextColor(150, 150, 150);
  const timestamp = new Date().toLocaleString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  doc.text(`Generated on ${timestamp}`, pageWidth / 2, yPosition, { align: 'center' });

  // Save the PDF
  const statusSuffix = statusFilter === 'all' ? 'All' :
    statusFilter === 'pending_approval' ? 'Pending' :
      statusFilter === 'approved' ? 'Approved' :
        statusFilter === 'rejected' ? 'Rejected' : 'Registrations';
  const fileName = `${event?.name?.replace(/[^a-z0-9]/gi, '_') || 'Event'}_${statusSuffix}_Registrations_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
};
