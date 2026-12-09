/**
 * Stream overlay (/overlay/:eventId) — the OBS browser-source page for
 * the YouTube stream. Transparent 1920x1080: nothing is painted except
 * the bottom player band, and the page renders literally nothing
 * whenever no player is on the block (and no fresh SOLD/UNSOLD result
 * is showing), so the OBS source composites nothing over the audience
 * or LED-wall shots.
 *
 * Live data reuses AuctionDisplay's exact plumbing: the Firestore
 * auction_state listener pushes on every bid, with GET
 * /api/auction/state/:eventId as the REST read and GET /api/players/:id
 * resolving the player on the block. No backend change, no new data
 * path. The LED board (/display/:eventId) and Live control are
 * untouched. OBS scene switching (and any future OBS WebSocket driving)
 * is the operator's job — this page only paints the card.
 *
 * Transparency note: App.css paints the body with a gradient, which
 * would make the OBS source opaque. While this page is mounted the
 * body background is forced transparent and restored on unmount.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { formatSerialNumber } from '@/utils/serialNumber';
import StreamOverlayCard from '@/components/broadcast/StreamOverlayCard';
import { useAuctionStateListener } from '@/lib/useAuctionStateListener';
import { mergeServerState } from '@/lib/auctionStateOptimistic';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
// Fallback state poll when the Firestore listener cannot attach.
const STATE_POLL_MS = 1500;
// Slow safety refresh while the listener is live (state is pushed).
const LIVE_SAFETY_MS = 30000;

function overlayStateEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.status === b.status &&
    a.current_player_id === b.current_player_id &&
    a.current_bid === b.current_bid &&
    a.current_team_id === b.current_team_id &&
    a.current_team_name === b.current_team_name &&
    (a.bid_history?.length || 0) === (b.bid_history?.length || 0) &&
    (a.last_result?.at || null) === (b.last_result?.at || null) &&
    (a.last_result?.type || null) === (b.last_result?.type || null) &&
    a.player_number === b.player_number &&
    a.total_players === b.total_players
  );
}

const StreamOverlay = () => {
  const { eventId } = useParams();
  const [auctionState, setAuctionState] = useState(null);
  const [currentPlayer, setCurrentPlayer] = useState(null);
  const [categories, setCategories] = useState([]);
  const [teams, setTeams] = useState([]);
  const [soldFlash, setSoldFlash] = useState(null);
  const prevPlayerRef = useRef(null);
  const prevBidRef = useRef(null);
  const prevPlayerIdRef = useRef(null);
  const stateInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  // The OBS browser source honours the page's alpha channel — but
  // App.css paints the body with a gradient, which would make the whole
  // 1920x1080 frame opaque. Force it transparent while mounted.
  useEffect(() => {
    const prev = document.body.style.background;
    document.body.style.background = 'transparent';
    return () => {
      document.body.style.background = prev;
    };
  }, []);

  // Categories — only needed to resolve the player's category name.
  const loadCategories = useCallback(async () => {
    if (!eventId) return;
    try {
      const { data } = await axios.get(`${API}/auctions/${eventId}/categories`);
      if (mountedRef.current && Array.isArray(data)) setCategories(data);
    } catch (error) {
      console.error('Failed to fetch overlay categories:', error);
    }
  }, [eventId]);

  // Teams — the bid panel needs the leading team's logo.
  const loadTeams = useCallback(async () => {
    if (!eventId) return;
    try {
      const { data } = await axios.get(`${API}/teams/event/${eventId}`);
      if (mountedRef.current && Array.isArray(data)) setTeams(data);
    } catch (error) {
      console.error('Failed to fetch overlay teams:', error);
    }
  }, [eventId]);

  // Applies a server state (REST or Firestore snapshot) to the overlay:
  // sold flash + current player. Mirrors AuctionDisplay.
  const applyOverlayState = useCallback((state) => {
    if (!state) return;
    setAuctionState((prev) => {
      const next = mergeServerState(prev, state);
      return overlayStateEqual(prev, next) ? prev : next;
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

  // Resolves the on-block player when it changes. Runs detached from
  // the state poll so a slow player fetch cannot pile up state requests.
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

  // Single REST state read (with an in-flight guard so slow responses
  // never overlap into the pending pile-up the old 1.5s loop produced).
  const loadState = useCallback(async () => {
    if (!eventId || stateInFlightRef.current) return null;
    stateInFlightRef.current = true;
    try {
      const { data } = await axios.get(`${API}/auction/state/${eventId}`);
      if (!mountedRef.current) return null;
      applyOverlayState(data);
      resolvePlayer(data);
      return data;
    } catch (error) {
      console.error('Failed to fetch overlay state:', error);
      return null;
    } finally {
      stateInFlightRef.current = false;
    }
  }, [eventId, applyOverlayState, resolvePlayer]);

  // Boot: categories + teams once + first state read.
  useEffect(() => {
    if (!eventId) return undefined;
    mountedRef.current = true;
    loadCategories();
    loadTeams();
    loadState();
    return () => {
      mountedRef.current = false;
    };
  }, [eventId, loadCategories, loadTeams, loadState]);

  // Live Firestore listener — the auction_state doc is pushed on every
  // bid, so the overlay updates the instant the operator taps. Falls
  // back to polling when the listener cannot attach.
  const handleLiveState = useCallback(
    (docState) => {
      const playerChanged = docState.current_player_id !== prevPlayerIdRef.current;
      applyOverlayState(docState);
      resolvePlayer(docState);
      if (playerChanged) loadState();
    },
    [applyOverlayState, resolvePlayer, loadState]
  );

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
      return () => clearInterval(id);
    }
    const id = setInterval(() => {
      if (document.hidden) return;
      loadState();
    }, STATE_POLL_MS);
    return () => clearInterval(id);
  }, [eventId, liveSync, loadState]);

  useEffect(() => {
    if (!soldFlash) return undefined;
    const t = setTimeout(() => setSoldFlash(null), 10000);
    return () => clearTimeout(t);
  }, [soldFlash?.key]);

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

  // Blank whenever no player is on the block and no fresh result is
  // flashing — the OBS source then composites nothing at all.
  if (!currentPlayer && !soldFlash) return null;

  return (
    <div
      style={{
        position: 'relative',
        width: 1920,
        height: 1080,
        overflow: 'hidden',
        background: 'transparent',
      }}
    >
      <StreamOverlayCard
        key={currentPlayer?.id || soldFlash?.key || 'overlay'}
        player={currentPlayer}
        serial={formatSerialNumber(currentPlayer?.serial_number)}
        categoryName={categoryName}
        currentBid={bidAmount}
        basePrice={currentPlayer?.base_price ?? currentPlayer?.current_price}
        hasBids={hasBids}
        leadingTeam={leadingTeam}
        result={soldFlash}
      />
    </div>
  );
};

export default StreamOverlay;
