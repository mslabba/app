/**
 * Player-card template config (issue #92).
 *
 * One config drives the player card in both places it appears: the
 * LED-wall / display-board card and the player-card PDF export. It is
 * stored per event on the Event record (`player_card_config`) and the
 * organiser edits it in Event Settings, with a live preview.
 *
 * The template is the uploaded design: dark navy landscape 16:9 card,
 * PowerAuction header top-left, league badge top-right, serial in a
 * cyan rounded box + category badge, big name, role pill, a four-stat
 * row (matches / runs / wickets / strike rate), then base price and
 * current bid in a blue box. Every template field is toggleable.
 */

export const PLAYER_CARD_CONFIG_FIELDS = [
  { key: 'showHeader', label: 'PowerAuction header', group: 'Header' },
  { key: 'showLeagueBadge', label: 'League badge', group: 'Header' },
  { key: 'showPhoto', label: 'Player photo', group: 'Card' },
  { key: 'showSerial', label: 'Serial number', group: 'Card' },
  { key: 'showCategory', label: 'Category badge', group: 'Card' },
  { key: 'showName', label: 'Player name', group: 'Card' },
  { key: 'showRole', label: 'Role', group: 'Card' },
  { key: 'showMatches', label: 'Matches', group: 'Stats' },
  { key: 'showRuns', label: 'Runs', group: 'Stats' },
  { key: 'showWickets', label: 'Wickets', group: 'Stats' },
  { key: 'showStrikeRate', label: 'Strike rate', group: 'Stats' },
  { key: 'showBasePrice', label: 'Base price', group: 'Prices' },
  { key: 'showCurrentBid', label: 'Current bid', group: 'Prices' },
];

export const DEFAULT_PLAYER_CARD_CONFIG = Object.fromEntries(
  PLAYER_CARD_CONFIG_FIELDS.map((f) => [f.key, true])
);

/**
 * Player-card templates. `classic` is the uploaded navy template the
 * card shipped with (issue #92) and stays the default, so events
 * that never picked a template render exactly as before. `stadium`
 * is the WhatsApp-shared stadium design (Dec 2026): floodlit
 * stadium background, pills + huge name + batting-style banner on
 * the left, tall photo frame with the opening price overlaid on the
 * right. The stadium template has no header / league-badge row and
 * shows the opening (base) price only — never the live current bid —
 * on the 16:9 card and in the PDF export; the display board adapts
 * the same visual language but still shows the live current bid in
 * its bid panel (see BoardPlayerView).
 */
export const PLAYER_CARD_TEMPLATES = [
  {
    id: 'classic',
    name: 'Classic',
    tagline: 'Navy card — header, four-stat row, base price + current bid.',
  },
  {
    id: 'stadium',
    name: 'Stadium',
    tagline: 'Floodlit stadium — pills, batting banner, photo + opening price.',
  },
];

export const PLAYER_CARD_TEMPLATE_IDS = PLAYER_CARD_TEMPLATES.map((t) => t.id);
export const DEFAULT_PLAYER_CARD_TEMPLATE = 'classic';

/** Lenient lookup — anything unknown/missing falls back to Classic. */
export function getPlayerCardTemplate(id) {
  if (typeof id === 'string') {
    const found = PLAYER_CARD_TEMPLATES.find((t) => t.id === id.trim().toLowerCase());
    if (found) return found;
  }
  return PLAYER_CARD_TEMPLATES[0];
}

/**
 * Stadium-template colourways, sampled from the shared design's
 * serial pill in each colour variant. `accent` drives the serial
 * pill, the batting-style banner, the stats-box border and the
 * photo-frame glow; `onAccent` is the text on an accent fill;
 * `tint` is the accent wash over the stadium background so each
 * colourway duotones the same green photo. `preview` is
 * [dark background, accent] for the settings swatch row.
 */
export const STADIUM_CARD_THEMES = [
  { id: 'cyan', name: 'Cyan', accent: '#00e5ff', onAccent: '#03222e', tint: 'rgba(0, 229, 255, 0.42)', glow: 'rgba(0, 229, 255, 0.45)', preview: ['#040b26', '#00e5ff'] },
  { id: 'silver', name: 'Silver', accent: '#d7dae0', onAccent: '#111318', tint: 'rgba(215, 218, 224, 0.30)', glow: 'rgba(215, 218, 224, 0.45)', preview: ['#111318', '#d7dae0'] },
  { id: 'pink', name: 'Pink', accent: '#ff2e9d', onAccent: '#2b0218', tint: 'rgba(255, 46, 157, 0.42)', glow: 'rgba(255, 46, 157, 0.45)', preview: ['#1c0212', '#ff2e9d'] },
  { id: 'gold', name: 'Gold', accent: '#f5b301', onAccent: '#241a02', tint: 'rgba(245, 179, 1, 0.40)', glow: 'rgba(245, 179, 1, 0.45)', preview: ['#171204', '#f5b301'] },
  { id: 'teal', name: 'Teal', accent: '#2ef5e9', onAccent: '#022723', tint: 'rgba(46, 245, 233, 0.40)', glow: 'rgba(46, 245, 233, 0.45)', preview: ['#022723', '#2ef5e9'] },
  { id: 'orange', name: 'Orange', accent: '#ff9e02', onAccent: '#1c0e01', tint: 'rgba(255, 158, 2, 0.42)', glow: 'rgba(255, 158, 2, 0.45)', preview: ['#1c0e01', '#ff9e02'] },
  { id: 'red', name: 'Red', accent: '#ff2020', onAccent: '#ffffff', tint: 'rgba(255, 32, 32, 0.45)', glow: 'rgba(255, 32, 32, 0.50)', preview: ['#1c0202', '#ff2020'] },
  { id: 'purple', name: 'Purple', accent: '#d988fe', onAccent: '#230233', tint: 'rgba(217, 136, 254, 0.42)', glow: 'rgba(217, 136, 254, 0.45)', preview: ['#16021f', '#d988fe'] },
  { id: 'blue', name: 'Blue', accent: '#1e9bff', onAccent: '#ffffff', tint: 'rgba(30, 155, 255, 0.45)', glow: 'rgba(30, 155, 255, 0.50)', preview: ['#020b1c', '#1e9bff'] },
  { id: 'maroon', name: 'Maroon', accent: '#f8bb12', onAccent: '#2b0103', tint: 'rgba(120, 10, 25, 0.55)', glow: 'rgba(248, 187, 18, 0.45)', preview: ['#2b0103', '#f8bb12'] },
];

export const STADIUM_CARD_THEME_IDS = STADIUM_CARD_THEMES.map((t) => t.id);
export const DEFAULT_STADIUM_CARD_THEME = 'cyan';

/** Lenient lookup — anything unknown/missing falls back to Cyan. */
export function getStadiumCardTheme(id) {
  if (typeof id === 'string') {
    const found = STADIUM_CARD_THEMES.find((t) => t.id === id.trim().toLowerCase());
    if (found) return found;
  }
  return STADIUM_CARD_THEMES[0];
}

/**
 * Merge a stored config over the defaults. Unknown keys are dropped,
 * non-booleans are coerced, and a missing/unset config (null, or an
 * event that was never configured) means "show every field" on the
 * Classic template in Cyan. `template` / `stadiumTheme` are validated
 * against the known ids and fall back to their defaults when unknown.
 */
export function normalizePlayerCardConfig(raw) {
  const template =
    raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.template === 'string'
      ? getPlayerCardTemplate(raw.template).id
      : DEFAULT_PLAYER_CARD_TEMPLATE;
  const stadiumTheme =
    raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.stadiumTheme === 'string'
      ? getStadiumCardTheme(raw.stadiumTheme).id
      : DEFAULT_STADIUM_CARD_THEME;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PLAYER_CARD_CONFIG, template, stadiumTheme };
  }
  const out = { ...DEFAULT_PLAYER_CARD_CONFIG, template, stadiumTheme };
  for (const { key } of PLAYER_CARD_CONFIG_FIELDS) {
    if (raw[key] !== undefined) out[key] = Boolean(raw[key]);
  }
  return out;
}

/** Format one stat value the way the template shows it. */
export function formatCardStatValue(key, value) {
  if (value == null) return null;
  if (key === 'strike_rate') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(1) : String(value);
  }
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-IN') : String(value);
}

/**
 * The four template stats, in template order, for a player — only
 * the ones that are both switched on in the config and present on
 * the player. For non-cricket players the goals/assists stats fill
 * the runs/wickets slots (gated by the same toggles) so the row is
 * not blank on a football/volleyball card.
 */
export function extractCardStats(player, config) {
  const cfg = normalizePlayerCardConfig(config);
  const stats = player?.stats || {};
  const slots = [
    { key: 'matches', label: 'MATCHES', flag: 'showMatches', statKey: 'matches' },
    { key: 'runs', label: 'RUNS', flag: 'showRuns', statKey: 'runs', fallbackKey: 'goals', fallbackLabel: 'GOALS' },
    { key: 'wickets', label: 'WICKETS', flag: 'showWickets', statKey: 'wickets', fallbackKey: 'assists', fallbackLabel: 'ASSISTS' },
    { key: 'strike_rate', label: 'STRIKE RATE', flag: 'showStrikeRate', statKey: 'strike_rate' },
  ];
  const out = [];
  for (const slot of slots) {
    if (!cfg[slot.flag]) continue;
    let statKey = slot.statKey;
    let label = slot.label;
    if (stats[statKey] == null && slot.fallbackKey && stats[slot.fallbackKey] != null) {
      statKey = slot.fallbackKey;
      label = slot.fallbackLabel;
    }
    if (stats[statKey] == null) continue;
    out.push({ key: slot.key, label, value: formatCardStatValue(statKey, stats[statKey]) });
  }
  return out;
}

/** The player from the uploaded template — used for the settings preview. */
export const SAMPLE_CARD_PLAYER = {
  id: 'preview',
  name: 'ARJUN NAIR',
  serial_number: 27,
  position: 'ALL-ROUNDER',
  category_name: 'PLATINUM',
  category_color: '#38bdf8',
  base_price: 10000,
  photo_url: null,
  stats: { matches: 42, runs: 1186, wickets: 38, strike_rate: 142.6 },
};

export const SAMPLE_CARD_CURRENT_BID = 24000;

/**
 * Batting style for the stadium template's banner (e.g. "RIGHT
 * HAND"). There is no batting_style column on the Player model, so
 * this reads the registration extra fields first and any direct
 * field second; a player without one simply gets no banner. Do not
 * invent a value — the banner is omitted when nothing is stored.
 */
export function getBattingStyle(player) {
  const style =
    player?.extra_fields?.batting_style ||
    player?.batting_style ||
    player?.batting ||
    null;
  return typeof style === 'string' && style.trim() ? style.trim() : null;
}

/** Sample player for the stadium-template preview — same player as
 * the Classic preview, plus the batting-style banner and a
 * ₹2,00,000 opening price, as in the shared design. Sample data
 * only; the template renders the real player object. */
export const SAMPLE_STADIUM_PLAYER = {
  ...SAMPLE_CARD_PLAYER,
  batting_style: 'RIGHT HAND',
  base_price: 200000,
};
