/**
 * Max-safe-bid display data for the Teams page.
 *
 * Source: GET /auctions/{eventId}/teams-safe-bid-summary, one call for
 * the whole event. Each entry carries `max_safe_bid` (remaining purse
 * minus base-price obligations for unfilled squad slots) and
 * `category_status` (the per-category obligations the figure was
 * computed from).
 *
 * A number is shown ONLY when the backend computed it from real
 * category data. The live Railway backend has returned zero categories
 * for an event while still returning a `max_safe_bid` equal to the
 * remaining purse — that is not an obligations-adjusted safe bid, so
 * it must never be displayed as one. When the entry is missing, or its
 * `category_status` is empty, the display value is null and the card
 * shows an em-dash.
 */

/** True when the summary entry was computed from real category data. */
export function hasCategoryData(entry) {
  return (
    !!entry &&
    !!entry.category_status &&
    typeof entry.category_status === 'object' &&
    Object.keys(entry.category_status).length > 0
  );
}

/**
 * The safe bid to display for one summary entry, or null when it
 * cannot be shown honestly (no entry, no category data, or no figure).
 */
export function displayableSafeBid(entry) {
  if (!hasCategoryData(entry)) return null;
  if (entry.max_safe_bid == null || Number.isNaN(Number(entry.max_safe_bid))) return null;
  return Number(entry.max_safe_bid);
}

/**
 * Build a { teamId: maxSafeBid | null } map from a teams-safe-bid
 * summary response. Tolerant of a missing/failed/empty response —
 * that just yields an empty map and every card shows an em-dash.
 */
export function buildSafeBidMap(summary) {
  if (!summary || !Array.isArray(summary.teams)) return {};
  const map = {};
  for (const team of summary.teams) {
    if (team && team.team_id) map[team.team_id] = displayableSafeBid(team);
  }
  return map;
}
