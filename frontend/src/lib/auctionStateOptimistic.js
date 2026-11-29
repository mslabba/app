/**
 * Pure auction-state transitions for optimistic operator bidding (issue #94).
 *
 * The operator panel shows a bid the instant a logo is tapped — it must not
 * wait for POST /bids/organizer-place and a refresh round-trip. These helpers
 * apply that bid (and undo / edit) to the local auctionState object; the
 * background save then confirms it against the server. They are pure so they
 * can be unit-tested without Firebase or axios.
 *
 * Server shape mirrored here (backend/server.py organizer-place / undo-last /
 * edit, Firestore path): bid_history is capped at the last 50 entries, undo
 * restores the previous bid for the player (or null when none is left), and
 * an edit only ever touches the latest bid for the player.
 */

/** Append a bid and make it the current bid. Returns prev unchanged when null. */
export function applyBidToState(prev, bid) {
  if (!prev || !bid) return prev;
  const history = [...(prev.bid_history || []), bid].slice(-50);
  return {
    ...prev,
    current_bid: bid.amount,
    current_team_id: bid.team_id,
    current_team_name: bid.team_name,
    bid_history: history,
  };
}

/** Remove the latest bid for this player; current bid falls back to the previous one. */
export function applyUndoToState(prev, playerId) {
  if (!prev) return prev;
  const history = [...(prev.bid_history || [])];
  let idx = -1;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i]?.player_id === playerId) {
      idx = i;
      break;
    }
  }
  if (idx === -1) return prev;
  history.splice(idx, 1);
  const remaining = history.filter((b) => b?.player_id === playerId);
  const previous = remaining.length ? remaining[remaining.length - 1] : null;
  return {
    ...prev,
    bid_history: history,
    current_bid: previous ? previous.amount : null,
    current_team_id: previous ? previous.team_id : null,
    current_team_name: previous ? previous.team_name || null : null,
  };
}

/** Correct the latest bid for this player to a new amount. */
export function applyEditToState(prev, playerId, amount) {
  if (!prev) return prev;
  const history = [...(prev.bid_history || [])];
  let idx = -1;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i]?.player_id === playerId) {
      idx = i;
      break;
    }
  }
  if (idx === -1) return prev;
  history[idx] = { ...history[idx], amount };
  return { ...prev, bid_history: history, current_bid: amount };
}

/**
 * Has the server echoed this optimistic bid? Bids for one lot are strictly
 * increasing, so (player, team, amount) identifies the bid.
 */
export function optimisticConfirmed(serverState, optimistic) {
  if (!serverState || !optimistic) return false;
  const history = serverState.bid_history || [];
  return history.some(
    (b) =>
      b?.player_id === optimistic.playerId &&
      b?.team_id === optimistic.teamId &&
      Number(b?.amount) === Number(optimistic.amount)
  );
}

/** Layer an optimistic bid on top of a server state that does not contain it yet. */
export function overlayOptimisticBid(serverState, optimistic) {
  if (!serverState || !optimistic) return serverState;
  if (optimisticConfirmed(serverState, optimistic)) return serverState;
  const bid = {
    id: optimistic.id,
    player_id: optimistic.playerId,
    event_id: optimistic.eventId,
    team_id: optimistic.teamId,
    team_name: optimistic.teamName,
    amount: optimistic.amount,
    timestamp: optimistic.timestamp,
    pending: true,
  };
  return applyBidToState(serverState, bid);
}

/**
 * Merge a server state (REST or Firestore snapshot) onto the previous one.
 * The Firestore auction_state doc has no server-computed serial fields
 * (total_players / player_number — the REST endpoint computes them), so keep
 * the previous values while the same player is on the block; a new player
 * drops them until the next REST read fills them in.
 */
export function mergeServerState(prev, serverState) {
  if (!serverState) return prev;
  if (!prev) return serverState;
  if (serverState.current_player_id !== prev.current_player_id) return serverState;
  const next = { ...serverState };
  if (next.total_players == null && prev.total_players != null) {
    next.total_players = prev.total_players;
  }
  if (next.player_number == null && prev.player_number != null) {
    next.player_number = prev.player_number;
  }
  return next;
}
