/**
 * Max-safe-bid helpers for Live control.
 *
 * A sale is blocked when its price exceeds the buying team's max safe bid
 * (remaining budget minus base-price obligations for unfilled squad
 * slots). The backend enforces the same rule in sell_player_directly;
 * these helpers let Live control block before the request is sent, with
 * the figures in the message. A null/unknown safe bid never blocks —
 * the calculation failing must not halt a live sale.
 */

const money = (n) => `₹${Number(n ?? 0).toLocaleString()}`;

/** True when the price exceeds the team's max safe bid. */
export function saleExceedsSafeBid(price, safeBid) {
  if (!safeBid || safeBid.max_safe_bid == null) return false;
  return price > safeBid.max_safe_bid;
}

/** Block message naming the figures, or null when the sale is allowed. */
export function safeBidBlockMessage(price, teamName, safeBid) {
  if (!saleExceedsSafeBid(price, safeBid)) return null;
  return (
    `Sale blocked: ${money(price)} exceeds ${teamName}'s max safe bid of ` +
    `${money(safeBid.max_safe_bid)} — the team must keep ` +
    `${money(safeBid.base_price_obligations || 0)} for base-price obligations`
  );
}
