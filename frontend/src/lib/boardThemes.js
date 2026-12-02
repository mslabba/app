/**
 * Display-board templates (issue #95).
 *
 * The organizer picks one per event on the display-board settings page;
 * the choice is stored on the Event record (`board_theme`) and both boards
 * read it from the event they already fetch. `midnight` is the look the
 * boards shipped with, so it is the default for old events and unknown ids.
 *
 * A theme drives the shell backdrop plus the bid accent (bid amount, bid
 * card tint, photo ring, bid-change glow). Everything else on the board
 * stays white-on-dark so the LED wall stays readable.
 */

export const BOARD_THEMES = [
  {
    id: 'midnight',
    name: 'Midnight',
    tagline: 'The original board — dark navy with a red glow and amber bids.',
    // Exact backdrop the boards shipped with.
    shellBackground:
      'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(176,16,32,0.35) 0%, transparent 55%), linear-gradient(160deg, #0a0809 0%, #1a1214 45%, #2a0e14 100%)',
    accent: '#fbbf24',
    accentSoft: 'rgba(245, 158, 11, 0.10)',
    accentBorder: 'rgba(251, 191, 36, 0.30)',
    accentGlow: 'rgba(251, 191, 36, 0.45)',
    ring: 'rgba(248, 113, 113, 0.5)',
    preview: ['#0a0809', '#2a0e14', '#fbbf24'],
  },
  {
    id: 'emerald',
    name: 'Emerald',
    tagline: 'Deep green arena with a mint bid — calm on a bright LED wall.',
    shellBackground:
      'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(16,185,129,0.28) 0%, transparent 55%), linear-gradient(160deg, #04120c 0%, #071f16 45%, #0b2e1e 100%)',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.10)',
    accentBorder: 'rgba(52, 211, 153, 0.35)',
    accentGlow: 'rgba(52, 211, 153, 0.45)',
    ring: 'rgba(52, 211, 153, 0.55)',
    preview: ['#04120c', '#0b2e1e', '#34d399'],
  },
  {
    id: 'royal',
    name: 'Royal',
    tagline: 'Deep violet with a lavender bid — for evening finals.',
    shellBackground:
      'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(139,92,246,0.32) 0%, transparent 55%), linear-gradient(160deg, #0d0918 0%, #1b1233 45%, #2a1a4d 100%)',
    accent: '#c4b5fd',
    accentSoft: 'rgba(196, 181, 253, 0.10)',
    accentBorder: 'rgba(196, 181, 253, 0.35)',
    accentGlow: 'rgba(196, 181, 253, 0.45)',
    ring: 'rgba(167, 139, 250, 0.55)',
    preview: ['#0d0918', '#2a1a4d', '#c4b5fd'],
  },
];

export const BOARD_THEME_IDS = BOARD_THEMES.map((t) => t.id);

export const DEFAULT_BOARD_THEME = BOARD_THEMES[0];

/** Lenient lookup — anything unknown/missing falls back to Midnight. */
export function getBoardTheme(id) {
  if (typeof id === 'string') {
    const found = BOARD_THEMES.find((t) => t.id === id.trim().toLowerCase());
    if (found) return found;
  }
  return DEFAULT_BOARD_THEME;
}
