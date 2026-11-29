/**
 * Unit tests for the optimistic operator-bidding state transitions (issue #94).
 * Mirrors the Firestore-path semantics in backend/server.py organizer-place /
 * undo-last / edit: history capped at 50, undo restores the previous bid for
 * the player (or null), edit touches only the latest bid for the player.
 */
import {
  applyBidToState,
  applyEditToState,
  applyUndoToState,
  mergeServerState,
  optimisticConfirmed,
  overlayOptimisticBid,
} from './auctionStateOptimistic';

const baseState = (overrides = {}) => ({
  id: 'auction_ev1',
  event_id: 'ev1',
  status: 'in_progress',
  current_player_id: 'p1',
  current_bid: 300000,
  current_team_id: 't1',
  current_team_name: 'Thunder Strikers',
  bid_history: [
    { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000, timestamp: '2026-11-29T10:00:00Z' },
  ],
  total_players: 24,
  player_number: 7,
  ...overrides,
});

const optimisticBid = {
  id: 'optimistic-1-t2',
  playerId: 'p1',
  eventId: 'ev1',
  teamId: 't2',
  teamName: 'Royal Challengers',
  amount: 320000,
  timestamp: '2026-11-29T10:01:00Z',
};

describe('optimistic bid state transitions (issue #94)', () => {
  test('applyBidToState appends and makes the bid current', () => {
    const next = applyBidToState(baseState(), {
      id: 'optimistic-1-t2',
      player_id: 'p1',
      team_id: 't2',
      team_name: 'Royal Challengers',
      amount: 320000,
      timestamp: '2026-11-29T10:01:00Z',
    });
    expect(next.current_bid).toBe(320000);
    expect(next.current_team_id).toBe('t2');
    expect(next.current_team_name).toBe('Royal Challengers');
    expect(next.bid_history).toHaveLength(2);
    expect(next.bid_history[1].amount).toBe(320000);
  });

  test('applyBidToState caps history at the last 50', () => {
    const history = Array.from({ length: 50 }, (_, i) => ({
      id: `b${i}`,
      player_id: 'p1',
      team_id: 't1',
      team_name: 'Thunder Strikers',
      amount: 10000 + i,
    }));
    const next = applyBidToState(baseState({ bid_history: history }), {
      id: 'b50',
      player_id: 'p1',
      team_id: 't2',
      team_name: 'Royal Challengers',
      amount: 999999,
    });
    expect(next.bid_history).toHaveLength(50);
    expect(next.bid_history[49].amount).toBe(999999);
    expect(next.bid_history[0].id).toBe('b1');
  });

  test('applyUndoToState restores the previous bid for the player', () => {
    const state = baseState({
      current_bid: 320000,
      current_team_id: 't2',
      current_team_name: 'Royal Challengers',
      bid_history: [
        { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000 },
        { id: 'b2', player_id: 'p1', team_id: 't2', team_name: 'Royal Challengers', amount: 320000 },
      ],
    });
    const next = applyUndoToState(state, 'p1');
    expect(next.current_bid).toBe(300000);
    expect(next.current_team_id).toBe('t1');
    expect(next.bid_history).toHaveLength(1);
  });

  test('applyUndoToState clears the current bid when no bids are left', () => {
    const next = applyUndoToState(baseState(), 'p1');
    expect(next.current_bid).toBeNull();
    expect(next.current_team_id).toBeNull();
    expect(next.current_team_name).toBeNull();
    expect(next.bid_history).toHaveLength(0);
  });

  test('applyUndoToState ignores bids for other players', () => {
    const state = baseState({
      bid_history: [
        { id: 'b0', player_id: 'p0', team_id: 't9', team_name: 'Old', amount: 50000 },
        { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000 },
      ],
    });
    const next = applyUndoToState(state, 'p1');
    expect(next.bid_history).toHaveLength(1);
    expect(next.bid_history[0].player_id).toBe('p0');
    expect(next.current_bid).toBeNull();
  });

  test('applyEditToState corrects only the latest bid for the player', () => {
    const state = baseState({
      current_bid: 320000,
      bid_history: [
        { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000 },
        { id: 'b2', player_id: 'p1', team_id: 't2', team_name: 'Royal Challengers', amount: 320000 },
      ],
    });
    const next = applyEditToState(state, 'p1', 325000);
    expect(next.current_bid).toBe(325000);
    expect(next.bid_history[0].amount).toBe(300000);
    expect(next.bid_history[1].amount).toBe(325000);
  });

  test('optimisticConfirmed matches on player + team + amount', () => {
    const echoed = baseState({
      bid_history: [
        { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000 },
        { id: 'real-id', player_id: 'p1', team_id: 't2', team_name: 'Royal Challengers', amount: 320000 },
      ],
    });
    expect(optimisticConfirmed(echoed, optimisticBid)).toBe(true);
    expect(optimisticConfirmed(baseState(), optimisticBid)).toBe(false);
    // Same amount, different team: not the same bid.
    expect(
      optimisticConfirmed(baseState(), { ...optimisticBid, teamId: 't1', amount: 300000 })
    ).toBe(true);
    expect(
      optimisticConfirmed(baseState(), { ...optimisticBid, teamId: 't2', amount: 300000 })
    ).toBe(false);
  });

  test('overlayOptimisticBid layers the bid onto a stale server state', () => {
    const next = overlayOptimisticBid(baseState(), optimisticBid);
    expect(next.current_bid).toBe(320000);
    expect(next.bid_history).toHaveLength(2);
    expect(next.bid_history[1].pending).toBe(true);
  });

  test('overlayOptimisticBid does not duplicate an echoed bid', () => {
    const echoed = baseState({
      bid_history: [
        { id: 'b1', player_id: 'p1', team_id: 't1', team_name: 'Thunder Strikers', amount: 300000 },
        { id: 'real-id', player_id: 'p1', team_id: 't2', team_name: 'Royal Challengers', amount: 320000 },
      ],
    });
    const next = overlayOptimisticBid(echoed, optimisticBid);
    expect(next).toBe(echoed);
  });

  test('mergeServerState keeps serial fields while the player is unchanged', () => {
    const prev = baseState();
    const fromFirestore = {
      id: 'auction_ev1',
      event_id: 'ev1',
      status: 'in_progress',
      current_player_id: 'p1',
      current_bid: 320000,
      current_team_id: 't2',
      current_team_name: 'Royal Challengers',
      bid_history: [],
    };
    const next = mergeServerState(prev, fromFirestore);
    expect(next.total_players).toBe(24);
    expect(next.player_number).toBe(7);
    expect(next.current_bid).toBe(320000);
  });

  test('mergeServerState drops serial fields when the player changes', () => {
    const prev = baseState();
    // A Firestore snapshot for a new lot carries no serial fields.
    const fromFirestore = { current_player_id: 'p2', current_bid: null };
    expect(mergeServerState(prev, fromFirestore).player_number).toBeUndefined();
    expect(mergeServerState(prev, fromFirestore).total_players).toBeUndefined();
    // A REST state that carries them keeps them.
    const fromRest = { ...baseState(), current_player_id: 'p2', player_number: 8 };
    expect(mergeServerState(prev, fromRest).player_number).toBe(8);
  });
});
