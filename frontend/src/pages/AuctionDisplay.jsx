/**
 * Organizer display board (/display/:eventId) — the full-screen board
 * layout from the board mockups. The player view honours the event's
 * `player_card_config` (Stadium template + colourway, Classic
 * default) — see BoardPlayerView; the 16:9 PlayerCard component
 * itself is only used by Event Settings preview + the PDF export.
 *
 * Top bar: event logo + name left, PowerAuction right (BoardTopBar).
 * Below it, one of two views, driven by the auction state's
 * `display_mode` ("player" | "teams", default "player"):
 *   - player: BoardPlayerView — square photo, middle (role pill +
 *     category badge, name, speciality, stats), right blue bid panel.
 *   - teams: TeamOverview — purse left / slots left per team + the
 *     latest-sale ticker.
 * The sold/unsold overlay is a transient moment that takes precedence
 * over either view; the random-pick spinner still covers the page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Trophy } from 'lucide-react';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { formatSerialNumber } from '@/utils/serialNumber';
import SoldOverlay from '@/components/broadcast/SoldOverlay';
import PlayerSpinner from '@/components/PlayerSpinner';
import BoardTopBar from '@/components/broadcast/BoardTopBar';
import BoardPlayerView from '@/components/broadcast/BoardPlayerView';
import TeamOverview from '@/components/broadcast/TeamOverview';
import { useAuctionStateListener } from '@/lib/useAuctionStateListener';
import { mergeServerState } from '@/lib/auctionStateOptimistic';
import { getBoardTheme } from '@/lib/boardThemes';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
// Fallback state poll when the Firestore listener cannot attach.
const STATE_POLL_MS = 1500;
// Slow safety refresh while the listener is live (state is pushed).
const LIVE_SAFETY_MS = 30000;
// Teams table refresh while the teams view is on the wall.
const TEAMS_REFRESH_MS = 15000;

function displayStateEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.status === b.status &&
    a.current_player_id === b.current_player_id &&
    a.current_bid === b.current_bid &&
    a.current_team_id === b.current_team_id &&
    a.current_team_name === b.current_team_name &&
    (a.display_mode || 'player') === (b.display_mode || 'player') &&
    (a.bid_history?.length || 0) === (b.bid_history?.length || 0) &&
    (a.spin?.winner_id || null) === (b.spin?.winner_id || null) &&
    (a.spin?.started_at || null) === (b.spin?.started_at || null) &&
    (a.last_result?.at || null) === (b.last_result?.at || null) &&
    (a.last_result?.type || null) === (b.last_result?.type || null) &&
    (a.timer?.updated_at || null) === (b.timer?.updated_at || null) &&
    a.player_number === b.player_number &&
    a.total_players === b.total_players
  );
}

const AuctionDisplay = () => {
  const { eventId } = useParams();
  const [event, setEvent] = useState(null);
  const [auctionState, setAuctionState] = useState(null);
  const [currentPlayer, setCurrentPlayer] = useState(null);
  const [categories, setCategories] = useState([]);
  const [teams, setTeams] = useState([]);
  const [playersList, setPlayersList] = useState(null);
  const [soldFlash, setSoldFlash] = useState(null);
  const prevPlayerRef = useRef(null);
  const prevBidRef = useRef(null);
  const prevPlayerIdRef = useRef(null);
  const stateInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  // Static data — event + categories. Changes rarely, so it loads once
  // on mount and when the tab becomes visible again.
  const loadStatic = useCallback(async () => {
    if (!eventId) return;
    try {
      const [catsResponse, eventResponse] = await Promise.all([
        axios.get(`${API}/auctions/${eventId}/categories`).catch(() => ({ data: [] })),
        axios.get(`${API}/auctions/${eventId}`).catch(() => ({ data: null })),
      ]);
      if (!mountedRef.current) return;
      setCategories(Array.isArray(catsResponse.data) ? catsResponse.data : []);
      if (eventResponse.data) setEvent(eventResponse.data);
    } catch (error) {
      console.error('Failed to fetch display static data:', error);
    }
  }, [eventId]);

  // Teams data — loaded once on mount (the bid panel needs the leading
  // team logo in player mode too) and refreshed while the teams view
  // is on the wall so purse/slots stay live.
  const loadTeams = useCallback(async () => {
    if (!eventId) return;
    try {
      const { data } = await axios.get(`${API}/teams/event/${eventId}`);
      if (mountedRef.current && Array.isArray(data)) setTeams(data);
    } catch (error) {
      console.error('Failed to fetch display teams:', error);
    }
  }, [eventId]);

  // Latest-sale fallback: the most recent sold player, only when the
  // auction state carries no sold last_result.
  const loadSoldPlayersFallback = useCallback(async () => {
    if (!eventId) return;
    try {
      const { data } = await axios.get(`${API}/auctions/${eventId}/players`);
      if (mountedRef.current && Array.isArray(data)) setPlayersList(data);
    } catch (error) {
      console.error('Failed to fetch display players for latest sale:', error);
    }
  }, [eventId]);

  // Applies a server state (REST or Firestore snapshot) to the board:
  // sold flash, bid trail, timer. The current player loads only when the
  // player on the block changes.
  const applyDisplayState = useCallback((state) => {
    if (!state) return;
    setAuctionState((prev) => {
      const next = mergeServerState(prev, state);
      return displayStateEqual(prev, next) ? prev : next;
    });

    const lr = state?.last_result;
    if (lr?.type && lr?.at) {
      const age = Date.now() - new Date(lr.at).getTime();
      if (age < 12000 && age >= 0) {
        setSoldFlash({
          type: lr.type,
          playerName: lr.player_name,
          teamName: lr.team_name,
          teamId: lr.team_id ?? null,
          teamLogoUrl: lr.team_logo_url
            ? convertGoogleDriveUrl(lr.team_logo_url)
            : null,
          price: lr.price,
          photoUrl: convertGoogleDriveUrl(lr.photo_url),
          key: lr.at,
          playerNumber: state.player_number ?? null,
        });
      }
    }

    if (!state.current_player_id) {
      if (prevPlayerRef.current && !lr) {
        const p = prevPlayerRef.current;
        if (p.status === 'sold' || prevBidRef.current?.team) {
          setSoldFlash({
            type: 'sold',
            playerName: p.name,
            teamName: prevBidRef.current?.team || p.sold_to_team_name,
            teamId: p.sold_to_team_id ?? null,
            teamLogoUrl: null,
            price: prevBidRef.current?.bid || p.sold_price,
            photoUrl: convertGoogleDriveUrl(p.photo_url),
            key: String(Date.now()),
            playerNumber: state.player_number ?? null,
          });
        }
      }
      setCurrentPlayer(null);
    }

    if (state.current_bid != null) {
      prevBidRef.current = {
        bid: state.current_bid,
        team: state.current_team_name,
      };
    }
  }, []);

  // Resolves the on-block player when it changes.
  // Runs detached from the state poll so a slow player fetch cannot pile
  // up state requests behind it.
  const resolvePlayer = useCallback((state) => {
    if (!state) return;
    const playerChanged = state.current_player_id !== prevPlayerIdRef.current;
    if (state.current_player_id) {
      if (!playerChanged) return;
      prevPlayerIdRef.current = state.current_player_id;
      axios
        .get(`${API}/players/${state.current_player_id}`)
        .then(({ data }) => {
          if (!mountedRef.current) return;
          setCurrentPlayer(data);
          prevPlayerRef.current = data;
        })
        .catch(() => {
          if (mountedRef.current) setCurrentPlayer(null);
        });
      return;
    }
    if (playerChanged) {
      prevPlayerIdRef.current = null;
    }
  }, []);

  // Single REST state read (with an in-flight guard so slow responses never
  // overlap into the pending pile-up the old 1.5s loop produced).
  const loadState = useCallback(async () => {
    if (!eventId || stateInFlightRef.current) return null;
    stateInFlightRef.current = true;
    try {
      const { data } = await axios.get(`${API}/auction/state/${eventId}`);
      if (!mountedRef.current) return null;
      applyDisplayState(data);
      resolvePlayer(data);
      return data;
    } catch (error) {
      console.error('Failed to fetch auction state:', error);
      return null;
    } finally {
      stateInFlightRef.current = false;
    }
  }, [eventId, applyDisplayState, resolvePlayer]);

  // Boot: static data + teams once + first state read.
  useEffect(() => {
    if (!eventId) return undefined;
    mountedRef.current = true;
    loadStatic();
    loadTeams();
    loadState();
    return () => {
      mountedRef.current = false;
    };
  }, [eventId, loadStatic, loadTeams, loadState]);

  // Live Firestore listener — the auction_state doc is pushed on every bid,
  // so the board updates the instant the operator taps. Falls back to
  // polling when the listener cannot attach (e.g. Firestore rules deny the
  // public read). The doc has no server-computed serial fields, so a new
  // lot triggers one REST read to fill the stored player serial number.
  const handleLiveState = useCallback((docState) => {
    const playerChanged = docState.current_player_id !== prevPlayerIdRef.current;
    applyDisplayState(docState);
    resolvePlayer(docState);
    if (playerChanged) loadState();
  }, [applyDisplayState, resolvePlayer, loadState]);

  const liveSync = useAuctionStateListener(eventId, {
    enabled: true,
    onState: handleLiveState,
  });

  // Polling — state-only ticks while the listener is down; a slow safety
  // refresh while it is live.
  useEffect(() => {
    if (!eventId) return undefined;
    if (liveSync) {
      const id = setInterval(() => {
        if (document.hidden) return;
        loadState();
      }, LIVE_SAFETY_MS);
      const onVisible = () => {
        if (document.hidden) return;
        loadStatic();
        loadState();
      };
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        clearInterval(id);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }
    const id = setInterval(() => {
      if (document.hidden) return;
      loadState();
    }, STATE_POLL_MS);
    return () => clearInterval(id);
  }, [eventId, liveSync, loadState, loadStatic]);

  useEffect(() => {
    if (!soldFlash) return undefined;
    const t = setTimeout(() => setSoldFlash(null), 10000);
    return () => clearTimeout(t);
  }, [soldFlash?.key]);

  const displayMode = auctionState?.display_mode || 'player';

  // While the teams view is on the wall, keep the table fresh and pull
  // the latest-sale fallback when the state carries no sold result.
  const lastResultType = auctionState?.last_result?.type;
  useEffect(() => {
    if (displayMode !== 'teams' || !eventId) return undefined;
    loadTeams();
    if (lastResultType !== 'sold') loadSoldPlayersFallback();
    const id = setInterval(() => {
      if (document.hidden) return;
      loadTeams();
    }, TEAMS_REFRESH_MS);
    return () => clearInterval(id);
  }, [displayMode, eventId, lastResultType, loadTeams, loadSoldPlayersFallback]);

  const categoryName = useMemo(() => {
    if (!currentPlayer?.category_id) return currentPlayer?.category || '—';
    return (
      categories.find((c) => c.id === currentPlayer.category_id)?.name ||
      currentPlayer.category ||
      '—'
    );
  }, [currentPlayer, categories]);

  const bidAmount =
    auctionState?.current_bid ?? currentPlayer?.base_price ?? currentPlayer?.current_price;

  const hasBids = (auctionState?.bid_history?.length || 0) > 0;

  // Leading team for the bid panel — logo from the teams list, name
  // falls back to the state's team name when the list has not loaded.
  const leadingTeam = useMemo(() => {
    const teamId = auctionState?.current_team_id;
    const team = teamId ? teams.find((t) => t.id === teamId) : null;
    const name = team?.name || auctionState?.current_team_name;
    if (!name) return null;
    return {
      name,
      logoUrl: team?.logo_url ? convertGoogleDriveUrl(team.logo_url) : null,
    };
  }, [auctionState?.current_team_id, auctionState?.current_team_name, teams]);

  // Team logos may be Google Drive links — convert once for the table.
  const displayTeams = useMemo(
    () =>
      teams.map((t) =>
        t?.logo_url ? { ...t, logo_url: convertGoogleDriveUrl(t.logo_url) } : t
      ),
    [teams]
  );

  // Latest sale for the teams ticker: the state's last_result while it
  // is a sale, else the most recent sold player from the players list.
  const latestSale = useMemo(() => {
    const lr = auctionState?.last_result;
    if (lr?.type === 'sold') {
      return { playerName: lr.player_name, teamName: lr.team_name, price: lr.price };
    }
    const sold = (playersList || []).filter(
      (p) => p?.status === 'sold' && p?.sold_price != null
    );
    if (sold.length === 0) return null;
    const last = sold[sold.length - 1];
    const teamName =
      teams.find((t) => t.id === last.sold_to_team_id)?.name ||
      last.sold_to_team_name ||
      null;
    return { playerName: last.name, teamName, price: last.sold_price };
  }, [auctionState?.last_result, playersList, teams]);

  // Sold-flash team logo: from last_result when present, else the teams
  // list (by id, then by name).
  const soldTeamLogoUrl = useMemo(() => {
    if (!soldFlash || soldFlash.type !== 'sold') return null;
    if (soldFlash.teamLogoUrl) return soldFlash.teamLogoUrl;
    const team = teams.find(
      (t) =>
        (soldFlash.teamId && t.id === soldFlash.teamId) ||
        (soldFlash.teamName && t.name === soldFlash.teamName)
    );
    return team?.logo_url ? convertGoogleDriveUrl(team.logo_url) : null;
  }, [soldFlash, teams]);

  // Display-board template (issue #95) — stored on the event; Midnight is
  // the look the board shipped with, so old events keep it. Only visible
  // behind the empty state now; the board views carry their own look.
  const theme = getBoardTheme(event?.board_theme);

  const spin = auctionState?.spin;
  // Latch spin so 1.5s polling does not remount/restart the wheel
  const latchedSpinRef = useRef(null);
  const [latchedSpin, setLatchedSpin] = useState(null);
  useEffect(() => {
    const active =
      spin?.winner_id && Array.isArray(spin?.players) && spin.players.length >= 2;
    if (active) {
      const key = `${spin.winner_id}|${spin.started_at || ''}`;
      if (latchedSpinRef.current?.key !== key) {
        latchedSpinRef.current = {
          key,
          spin: {
            winner_id: spin.winner_id,
            started_at: spin.started_at,
            players: spin.players.map((p) => ({ ...p })),
          },
          at: Date.now(),
        };
        setLatchedSpin(latchedSpinRef.current.spin);
      }
      return undefined;
    }
    if (latchedSpinRef.current) {
      const elapsed = Date.now() - (latchedSpinRef.current.at || 0);
      const remaining = Math.max(300, 10500 - elapsed);
      const t = setTimeout(() => {
        latchedSpinRef.current = null;
        setLatchedSpin(null);
      }, remaining);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [spin]);
  const showSpin = Boolean(latchedSpin?.winner_id);

  return (
    <div
      className="relative flex h-screen w-full flex-col overflow-hidden"
      style={{ background: theme.shellBackground }}
    >
      {showSpin && latchedSpin && (
        <PlayerSpinner
          key={latchedSpinRef.current?.key || latchedSpin.winner_id}
          players={latchedSpin.players}
          winnerId={latchedSpin.winner_id}
          spinKey={latchedSpin.started_at || latchedSpin.winner_id}
        />
      )}
      <BoardTopBar event={event} />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {soldFlash && !showSpin && (
          <SoldOverlay
            key={soldFlash.key || `${soldFlash.playerName}-${soldFlash.price}`}
            type={soldFlash.type}
            playerName={soldFlash.playerName}
            teamName={soldFlash.teamName}
            price={soldFlash.price}
            photoUrl={soldFlash.photoUrl}
            playerNumber={soldFlash.playerNumber}
            teamLogoUrl={soldTeamLogoUrl}
          />
        )}
        {displayMode === 'teams' ? (
          <TeamOverview teams={displayTeams} latestSale={latestSale} />
        ) : currentPlayer && auctionState ? (
          <BoardPlayerView
            key={currentPlayer.id || currentPlayer.name}
            player={currentPlayer}
            serial={formatSerialNumber(currentPlayer?.serial_number)}
            categoryName={categoryName}
            currentBid={bidAmount}
            basePrice={currentPlayer?.base_price ?? currentPlayer?.current_price}
            hasBids={hasBids}
            leadingTeam={leadingTeam}
            cardConfig={event?.player_card_config}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <Trophy className="mb-1 h-12 w-12 text-white/30" />
            <p className="text-xl text-white/70">No active player</p>
            <p className="mt-1 text-sm text-white/45">Waiting for the next player…</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuctionDisplay;
