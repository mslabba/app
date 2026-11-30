/**
 * Organizer display board (/display/:eventId) — the player card ONLY.
 *
 * The board shows exactly what the Event Settings card preview shows:
 * the PlayerCard (same config, same template), scaled to fill the wall.
 * No sponsor strip, no "On the block" header, no timer, no latest-bids
 * list — those live on the operator control panel, not the wall.
 * The sold flash and the random-pick spinner are kept: they are transient
 * auction moments that briefly replace the card, not board chrome.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Trophy } from 'lucide-react';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import SoldOverlay from '@/components/broadcast/SoldOverlay';
import PlayerSpinner from '@/components/PlayerSpinner';
import PlayerCard from '@/components/PlayerCard';
import { normalizePlayerCardConfig } from '@/lib/playerCardConfig';
import { useAuctionStateListener } from '@/lib/useAuctionStateListener';
import { mergeServerState } from '@/lib/auctionStateOptimistic';
import { getBoardTheme } from '@/lib/boardThemes';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
// Fallback state poll when the Firestore listener cannot attach.
const STATE_POLL_MS = 1500;
// Slow safety refresh while the listener is live (state is pushed).
const LIVE_SAFETY_MS = 30000;

function displayStateEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.status === b.status &&
    a.current_player_id === b.current_player_id &&
    a.current_bid === b.current_bid &&
    a.current_team_id === b.current_team_id &&
    a.current_team_name === b.current_team_name &&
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
  const [soldFlash, setSoldFlash] = useState(null);
  const prevPlayerRef = useRef(null);
  const prevBidRef = useRef(null);
  const [bidPulse, setBidPulse] = useState(false);
  const prevBidAmountRef = useRef(null);
  const prevPlayerIdRef = useRef(null);
  const stateInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  // Static data — event + categories (the card needs both). Changes
  // rarely, so it loads once on mount and when the tab becomes visible
  // again. Sponsors and team logos are no longer fetched here: the board
  // shows only the player card.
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

  // Boot: static data once + first state read.
  useEffect(() => {
    if (!eventId) return undefined;
    mountedRef.current = true;
    loadStatic();
    loadState();
    return () => {
      mountedRef.current = false;
    };
  }, [eventId, loadStatic, loadState]);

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

  const categoryName = useMemo(() => {
    if (!currentPlayer?.category_id) return currentPlayer?.category || '—';
    return (
      categories.find((c) => c.id === currentPlayer.category_id)?.name ||
      currentPlayer.category ||
      '—'
    );
  }, [currentPlayer, categories]);

  const photoSrc = convertGoogleDriveUrl(
    currentPlayer?.photo_url || currentPlayer?.image_url || soldFlash?.photoUrl
  );

  const bidAmount =
    auctionState?.current_bid ?? currentPlayer?.base_price ?? currentPlayer?.current_price;

  // Display-board template (issue #95) — stored on the event; Midnight is
  // the look the board shipped with, so old events keep it.
  const theme = getBoardTheme(event?.board_theme);

  // Light glow pulse on the bid card when the current bid moves (issue #83)
  useEffect(() => {
    if (bidAmount == null) return;
    if (prevBidAmountRef.current != null && prevBidAmountRef.current !== bidAmount) {
      setBidPulse(true);
      const t = setTimeout(() => setBidPulse(false), 600);
      prevBidAmountRef.current = bidAmount;
      return () => clearTimeout(t);
    }
    prevBidAmountRef.current = bidAmount;
  }, [bidAmount]);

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
      {soldFlash && !showSpin && (
        <SoldOverlay
          key={soldFlash.key || `${soldFlash.playerName}-${soldFlash.price}`}
          type={soldFlash.type}
          playerName={soldFlash.playerName}
          teamName={soldFlash.teamName}
          price={soldFlash.price}
          photoUrl={soldFlash.photoUrl}
          playerNumber={soldFlash.playerNumber}
        />
      )}
      {/* Page header: PowerAuction top-left, event top-right. The card
          hides its own header (hideHeader) so the logos sit at the top
          of the page, not in the middle of it. */}
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <span className="flex items-center gap-2.5 text-xl font-black tracking-tight text-white sm:text-2xl">
          <img
            src="/images/sports/logo-final.png"
            alt=""
            className="h-9 w-9 shrink-0 object-contain sm:h-10 sm:w-10"
          />
          PowerAuction
        </span>
        {event?.name && (
          <span className="flex min-w-0 items-center gap-2.5 text-base font-bold uppercase tracking-wider text-white/90 sm:text-lg">
            {event?.logo_url && (
              <img
                src={convertGoogleDriveUrl(event.logo_url)}
                alt=""
                className="h-9 w-9 shrink-0 rounded object-cover sm:h-10 sm:w-10"
              />
            )}
            <span className="truncate">{event.name}</span>
          </span>
        )}
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {currentPlayer && auctionState ? (
          <div
            key={currentPlayer.id || currentPlayer.name}
            className="block-enter"
            style={{ width: 'min(94vw, calc((100vh - 6rem) * 16 / 9))' }}
          >
            <PlayerCard
              player={currentPlayer}
              leagueName={event?.name}
              leagueLogoUrl={event?.logo_url}
              categoryName={categoryName}
              currentBid={bidAmount}
              config={normalizePlayerCardConfig(event?.player_card_config)}
              photoSrc={photoSrc}
              bidPulse={bidPulse}
              baseFontMax={32}
              hideHeader
            />
          </div>
        ) : (
          <div className="text-center">
            <Trophy className="mx-auto mb-3 h-12 w-12 text-white/30" />
            <p className="text-xl text-white/70">No active player</p>
            <p className="mt-1 text-sm text-white/45">Waiting for the next player…</p>
          </div>
        )}
      </div>
    </div>
  );

};

export default AuctionDisplay;
