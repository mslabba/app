/**
 * Highest Sold Players ranking.
 *
 * Shared by the organiser-facing list and its PDF export so both
 * always show the same order, ranks and resolved team/category data.
 */

export const HIGHEST_SOLD_LIMITS = [
  { value: '10', label: 'Top 10' },
  { value: '20', label: 'Top 20' },
  { value: 'all', label: 'All sold' },
];

const asArray = (value) => (Array.isArray(value) ? value : []);

const firstPresent = (...values) =>
  values.find((value) => value !== null && value !== undefined && value !== '');

const numeric = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

export function getFinalSoldPrice(player) {
  return numeric(
    firstPresent(player?.sold_price, player?.final_price, player?.sale_price)
  );
}

function isSoldPlayer(player) {
  if (!player || getFinalSoldPrice(player) <= 0) return false;

  const status = String(player.status || '').trim().toLowerCase();
  if (status) return status === 'sold';

  // Some older/public player payloads omit status. Treat those as
  // sold only when both a final price and a buying team are present;
  // never infer a sale from base price alone.
  return Boolean(
    firstPresent(
      player.sold_to_team_id,
      player.sold_team_id,
      player.team_id,
      player.team?.id,
      player.team_name,
      player.sold_to_team_name,
      player.team?.name
    )
  );
}

function resolveCategory(player, categories) {
  const byId = categories.find((category) => category.id === player.category_id);
  if (byId) return byId;

  const rawName = firstPresent(
    player.category_name,
    player.registration_category,
    player.category?.name,
    typeof player.category === 'string' ? player.category : null
  );
  if (!rawName) return null;

  return (
    categories.find(
      (category) =>
        category.id === rawName ||
        String(category.name || '').toLowerCase() === String(rawName).toLowerCase()
    ) || { id: `name:${rawName}`, name: rawName, color: '#64748b' }
  );
}

function resolveTeam(player, teams) {
  const teamId = firstPresent(
    player.sold_to_team_id,
    player.sold_team_id,
    player.team_id,
    player.team?.id
  );
  const byId = teams.find((team) => team.id === teamId);
  if (byId) return byId;

  const rawName = firstPresent(
    player.sold_to_team_name,
    player.team_name,
    player.team?.name,
    typeof player.team === 'string' ? player.team : null
  );
  if (!rawName) return null;

  return (
    teams.find(
      (team) => String(team.name || '').toLowerCase() === String(rawName).toLowerCase()
    ) || { id: teamId || `name:${rawName}`, name: rawName }
  );
}

export function normalizeHighestSoldLimit(limit) {
  if (limit === 'all' || limit === Infinity) return 'all';
  const parsed = Number.parseInt(limit, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
}

/**
 * Rank sold players by final price descending.
 *
 * Equal final prices share the same competition rank (1, 2, 2, 4).
 * Within a tie, ordering is deterministic: higher base price first,
 * then player name, then serial/id. Unsold players and sold records
 * without a positive final price are excluded. `limit` accepts 10,
 * 20, another positive number, or "all".
 */
export function rankHighestSoldPlayers(players, teams = [], categories = [], limit = 10) {
  const safeTeams = asArray(teams);
  const safeCategories = asArray(categories);
  const normalizedLimit = normalizeHighestSoldLimit(limit);

  const sorted = asArray(players)
    .filter(isSoldPlayer)
    .map((player) => {
      const team = resolveTeam(player, safeTeams);
      const category = resolveCategory(player, safeCategories);
      return {
        ...player,
        finalPrice: getFinalSoldPrice(player),
        basePrice: numeric(player.base_price),
        photoUrl: firstPresent(player.photo_url, player.image_url) || null,
        team,
        teamId: team?.id || null,
        teamName: team?.name || 'Unknown team',
        teamLogoUrl: team?.logo_url || null,
        teamColor: team?.color || null,
        category,
        categoryName: category?.name || null,
        role: firstPresent(player.position, player.specialty, player.role) || null,
      };
    })
    .sort(
      (a, b) =>
        b.finalPrice - a.finalPrice ||
        b.basePrice - a.basePrice ||
        String(a.name || '').localeCompare(String(b.name || '')) ||
        numeric(a.serial_number) - numeric(b.serial_number) ||
        String(a.id || '').localeCompare(String(b.id || ''))
    );

  const ranked = sorted.reduce((result, player, index) => {
    const previous = result[index - 1];
    result.push({
      ...player,
      position: index + 1,
      rank:
        previous && player.finalPrice === previous.finalPrice
          ? previous.rank
          : index + 1,
    });
    return result;
  }, []);

  return normalizedLimit === 'all' ? ranked : ranked.slice(0, normalizedLimit);
}

export function countHighestSoldPlayers(players) {
  return asArray(players).filter(isSoldPlayer).length;
}

export function highestSoldLimitLabel(limit, shownCount) {
  const normalizedLimit = normalizeHighestSoldLimit(limit);
  if (normalizedLimit === 'all') return `All ${shownCount} sold`;
  return `Top ${Math.min(normalizedLimit, shownCount)}`;
}
