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
 * Merge a stored config over the defaults. Unknown keys are dropped,
 * non-booleans are coerced, and a missing/unset config (null, or an
 * event that was never configured) means "show every field".
 */
export function normalizePlayerCardConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PLAYER_CARD_CONFIG };
  }
  const out = { ...DEFAULT_PLAYER_CARD_CONFIG };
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
