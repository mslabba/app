/**
 * Safe-bid + category-max warnings for Live control.
 *
 * WARNINGS ONLY. The operator always proceeds after seeing them — the
 * sale block from PR #111 was reverted after it misfired live and
 * must not come back. These helpers only decide what to show.
 *
 * The category limits read the category's own configured min/max
 * (``category_limit`` from GET /teams/{id}/max-safe-bid/{event}, or
 * the per-team ``category_counts`` + ``categories`` from the summary
 * endpoint) — nothing is hardcoded to any one category.
 */

const money = (n) => `₹${Number(n ?? 0).toLocaleString('en-IN')}`;

/**
 * Warning when a team already holds the category maximum, or null.
 * ``limit`` is the backend ``category_limit`` block (snake_case):
 * { category_name, current_count, max_players, at_max }.
 */
export function categoryMaxWarningMessage(teamName, limit) {
  if (!limit || !limit.at_max) return null;
  const plural = limit.current_count === 1 ? 'player' : 'players';
  return (
    `${teamName} already has ${limit.current_count} ${limit.category_name} ${plural} ` +
    `(max ${limit.max_players}) — this category is complete for them.`
  );
}

/**
 * Warning when the entered sale price exceeds the team's safe bid, or
 * null. ``safeBid`` is the single-team max-safe-bid payload (or null
 * when it could not be computed — never warns on its own).
 */
export function safeBidExceededWarningMessage(price, teamName, safeBid) {
  if (!safeBid || safeBid.max_safe_bid == null) return null;
  const amount = Number(price);
  if (Number.isNaN(amount) || amount <= Number(safeBid.max_safe_bid)) return null;
  return (
    `Sale price ${money(amount)} is above ${teamName}'s safe bid of ` +
    `${money(safeBid.max_safe_bid)} — they must keep ` +
    `${money(safeBid.base_price_obligations || 0)} in reserve for players they still need to buy.`
  );
}

/**
 * Category-max state for one team from summary data, or null.
 * ``categoryCounts`` is a summary entry's { categoryId: count } map,
 * ``categories`` the summary's category descriptors. Returns the same
 * snake_case shape as the backend ``category_limit`` block.
 */
export function teamCategoryLimit(categoryCounts, categories, categoryId) {
  if (!categoryId || !Array.isArray(categories)) return null;
  const cat = categories.find((c) => c.id === categoryId);
  if (!cat) return null;
  const current = (categoryCounts || {})[categoryId] ?? 0;
  return {
    category_id: cat.id,
    category_name: cat.name,
    min_players: cat.min_players,
    max_players: cat.max_players,
    current_count: current,
    remaining_slots: Math.max(0, cat.max_players - current),
    at_max: current >= cat.max_players,
  };
}
