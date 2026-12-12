import { convertGoogleDriveUrl } from '@/utils/imageUtils';

/**
 * Fallback SOLD flash for the LED board and the stream overlay.
 *
 * When a lot resolves, the boards flash from state.last_result — but
 * if the block clears with no last_result (an old lot, or a path that
 * clears the block without recording one), the boards fall back to the
 * last player on the block. Only the player record itself saying
 * "sold" justifies that flash: a bid alone must not, or a player
 * marked unsold after attracting bids wrongly flashes SOLD on the
 * wall and the stream.
 *
 * Returns the flash object, or null when no flash is justified.
 * `prevBid` is the last { bid, team } seen for the lot, if any.
 */
export function fallbackSoldFlash(prevPlayer, prevBid, playerNumber) {
  if (!prevPlayer || prevPlayer.status !== 'sold') return null;
  return {
    type: 'sold',
    playerName: prevPlayer.name,
    teamName: prevBid?.team || prevPlayer.sold_to_team_name,
    teamId: prevPlayer.sold_to_team_id ?? null,
    teamLogoUrl: null,
    price: prevBid?.bid || prevPlayer.sold_price,
    photoUrl: convertGoogleDriveUrl(prevPlayer.photo_url),
    key: String(Date.now()),
    playerNumber: playerNumber ?? null,
  };
}
