/**
 * Organizer display board (/display/:eventId) — fixed viewport, sponsors + bids.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Badge } from '@/components/ui/badge';
import { Trophy, Target } from 'lucide-react';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { formatTimer, useBoardCountdown } from '@/lib/auctionTimer';
import { describeExtraFields } from '@/lib/registrationFormConfig';
import SoldOverlay from '@/components/broadcast/SoldOverlay';
import BroadcastShell from '@/components/broadcast/BroadcastShell';
import PlayerSpinner from '@/components/PlayerSpinner';
import { useAuctionStateListener } from '@/lib/useAuctionStateListener';
import { mergeServerState } from '@/lib/auctionStateOptimistic';
import { cn } from '@/lib/utils';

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

const formatCurrency = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(amount));
};

const AuctionDisplay = () => {
  const { eventId } = useParams();
  const [event, setEvent] = useState(null);
  const [sponsors, setSponsors] = useState([]);
  const [auctionState, setAuctionState] = useState(null);
  const [currentPlayer, setCurrentPlayer] = useState(null);
  const [categories, setCategories] = useState([]);
  const [teamsSafeBidSummary, setTeamsSafeBidSummary] = useState(null);
  const [teamLogos, setTeamLogos] = useState({});
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [soldFlash, setSoldFlash] = useState(null);
  const prevPlayerRef = useRef(null);
  const prevBidRef = useRef(null);
  const [bidPulse, setBidPulse] = useState(false);
  const prevBidAmountRef = useRef(null);
  const prevPlayerIdRef = useRef(null);
  const stateInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  // Static data — event, categories, sponsors, team logos. Changes rarely,
  // so it loads once on mount and when the tab becomes visible again.
  const loadStatic = useCallback(async () => {
    if (!eventId) return;
    try {
      const [catsResponse, eventResponse, sponsorsResponse, teamsResponse] =
        await Promise.all([
          axios.get(`${API}/auctions/${eventId}/categories`).catch(() => ({ data: [] })),
          axios.get(`${API}/auctions/${eventId}`).catch(() => ({ data: null })),
          axios.get(`${API}/sponsors/event/${eventId}`).catch(() => ({ data: [] })),
          axios.get(`${API}/teams/event/${eventId}`).catch(() => ({ data: null })),
        ]);
      if (!mountedRef.current) return;
      setCategories(Array.isArray(catsResponse.data) ? catsResponse.data : []);
      if (eventResponse.data) setEvent(eventResponse.data);
      const sp = Array.isArray(sponsorsResponse.data) ? sponsorsResponse.data : [];
      setSponsors(sp.filter((s) => s.is_active !== false));
      if (Array.isArray(teamsResponse.data)) {
        const logos = {};
        teamsResponse.data.forEach((t) => {
          if (t?.logo_url) {
            const url = convertGoogleDriveUrl(t.logo_url);
            logos[t.id] = url;
            if (t.name) logos[`name:${t.name}`] = url;
          }
        });
        setTeamLogos(logos);
      }
    } catch (error) {
      console.error('Failed to fetch display static data:', error);
    }
  }, [eventId]);

  const loadSafeBid = useCallback(async () => {
    if (!eventId) return;
    try {
      const safeBidResponse = await axios.get(
        `${API}/auctions/${eventId}/teams-safe-bid-summary`
      );
      if (mountedRef.current) setTeamsSafeBidSummary(safeBidResponse.data);
    } catch {
      // optional
    }
  }, [eventId]);

  // Applies a server state (REST or Firestore snapshot) to the board:
  // sold flash, bid trail, timer. The current player + safe-bid summary
  // load only when the player on the block changes.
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
          totalPlayers: state.total_players ?? null,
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
            totalPlayers: state.total_players ?? null,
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

    setLastUpdated(new Date());
  }, []);

  // Resolves the on-block player (and safe-bid summary) when it changes.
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
      loadSafeBid();
      return;
    }
    if (playerChanged) {
      prevPlayerIdRef.current = null;
      loadSafeBid();
    }
  }, [loadSafeBid]);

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
    loadSafeBid();
    return () => {
      mountedRef.current = false;
    };
  }, [eventId, loadStatic, loadState, loadSafeBid]);

  // Live Firestore listener — the auction_state doc is pushed on every bid,
  // so the board updates the instant the operator taps. Falls back to
  // polling when the listener cannot attach (e.g. Firestore rules deny the
  // public read). The doc has no server-computed serial fields, so a new
  // lot triggers one REST read to fill "Player N of M".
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
        loadSafeBid();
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
  }, [eventId, liveSync, loadState, loadSafeBid, loadStatic]);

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

  const { secondsLeft, paused: timerPaused, hasTimer } = useBoardCountdown(auctionState);
  const auctionPaused = auctionState?.status === 'paused';

  const showTimer =
    currentPlayer &&
    (auctionState?.status === 'in_progress' || auctionPaused) &&
    hasTimer &&
    secondsLeft != null;
  const showPaused = Boolean(currentPlayer && (auctionPaused || timerPaused));

  const logoFor = (teamId, teamName) =>
    (teamId && teamLogos[teamId]) || (teamName && teamLogos[`name:${teamName}`]) || null;

  const playerAttributes = useMemo(() => {
    if (!currentPlayer) return [];
    const out = [];
    describeExtraFields(event, currentPlayer.extra_fields).forEach((f) => {
      if (f.value === '' || /^https?:\/\//i.test(f.value)) return;
      out.push({ key: `x-${f.key}`, label: f.label, value: f.value });
    });
    const st = currentPlayer.stats || {};
    [
      ['matches', 'Matches'],
      ['runs', 'Runs'],
      ['wickets', 'Wickets'],
      ['goals', 'Goals'],
      ['assists', 'Assists'],
    ].forEach(([k, label]) => {
      if (st[k] != null && st[k] !== '') out.push({ key: `s-${k}`, label, value: String(st[k]) });
    });
    if (st.custom && typeof st.custom === 'object') {
      Object.entries(st.custom).forEach(([k, v]) => {
        if (v == null || v === '' || typeof v === 'object') return;
        out.push({ key: `c-${k}`, label: k.replace(/_/g, ' '), value: String(v) });
      });
    }
    if (currentPlayer.previous_team) {
      out.push({ key: 'prev', label: 'Previous team', value: currentPlayer.previous_team });
    }
    return out.slice(0, 8);
  }, [currentPlayer, event]);

  const bidAmount =
    auctionState?.current_bid ?? currentPlayer?.base_price ?? currentPlayer?.current_price;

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

  const latestBids = Array.isArray(auctionState?.bid_history)
    ? [...auctionState.bid_history].slice(-2).reverse()
    : [];

  const teams = teamsSafeBidSummary?.teams || [];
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
    <BroadcastShell
      event={event || { name: 'Live auction', logo_url: null }}
      sponsors={sponsors}
      footerLeft="Display board"
      footerRight={lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : undefined}
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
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
            totalPlayers={soldFlash.totalPlayers}
          />
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden lg:grid-cols-12 lg:gap-4">
          {/* Main player panel */}
          <div className="flex min-h-0 flex-col overflow-hidden lg:col-span-8">
            {currentPlayer && auctionState ? (
              <div
                key={currentPlayer.id || currentPlayer.name}
                className="block-enter flex min-h-0 flex-1 flex-col rounded-2xl border border-white/15 bg-black/30 p-3 sm:p-4"
              >
                <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <span className="flex items-center text-sm font-semibold text-white/80">
                      <Trophy className="mr-1.5 h-4 w-4 text-red-300" />
                      On the block
                    </span>
                    {auctionState.player_number != null &&
                      auctionState.total_players != null && (
                        <span
                          className="block-fade-up rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wide text-white ring-1 ring-white/20"
                          style={{ animationDelay: '0.06s' }}
                        >
                          Player {auctionState.player_number} of {auctionState.total_players}
                        </span>
                      )}
                  </span>
                  {showPaused && (
                    <span className="animate-pulse rounded-xl bg-amber-500/90 px-3 py-1 text-sm font-black uppercase tracking-widest text-black sm:text-base">
                      ⏸ Paused
                    </span>
                  )}
                  {showTimer && (
                    <span
                      className={cn(
                        'rounded-xl px-3 py-1 font-mono text-xl font-bold tabular-nums ring-1 sm:text-2xl',
                        showPaused
                          ? 'bg-amber-500/20 text-amber-100 ring-amber-400/50'
                          : secondsLeft <= 10
                          ? 'bg-red-600/40 text-red-100 ring-red-400/50'
                          : 'bg-white/10 text-white ring-white/20'
                      )}
                    >
                      {formatTimer(secondsLeft)}
                    </span>
                  )}
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 items-center gap-3 overflow-hidden md:grid-cols-2 md:gap-4">
                  <div className="flex min-h-0 items-center justify-center">
                    <div className="relative aspect-square h-full max-h-[min(40vh,320px)] w-full max-w-[min(40vh,320px)]">
                      <div
                        className="block-ring-pulse pointer-events-none absolute -inset-1 rounded-[1.25rem] ring-2 ring-red-400/50"
                        aria-hidden
                      />
                      <div className="block-photo-enter relative h-full w-full overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/15">
                        {photoSrc ? (
                          <img
                            src={photoSrc}
                            alt={currentPlayer.name}
                            className="h-full w-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-5xl font-black text-white/25">
                            {(currentPlayer.name || '?').charAt(0)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex min-h-0 flex-col justify-center gap-2 overflow-hidden">
                    <h2
                      className="block-fade-up truncate text-3xl font-black sm:text-4xl md:text-5xl"
                      style={{ animationDelay: '0.12s' }}
                    >
                      {currentPlayer.name}
                    </h2>
                    <p
                      className="block-fade-up truncate text-sm text-white/65"
                      style={{ animationDelay: '0.2s' }}
                    >
                      {[currentPlayer.position, categoryName, currentPlayer.specialty]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p
                      className="block-fade-up text-xs text-white/45"
                      style={{ animationDelay: '0.24s' }}
                    >
                      Base {formatCurrency(currentPlayer.base_price)}
                    </p>

                    {playerAttributes.length > 0 && (
                      <div
                        className="block-fade-up grid grid-cols-2 gap-1.5 sm:grid-cols-3"
                        style={{ animationDelay: '0.27s' }}
                      >
                        {playerAttributes.map((a) => (
                          <div
                            key={a.key}
                            className="min-w-0 rounded-lg border border-white/10 bg-white/5 px-2 py-1"
                          >
                            <p className="truncate text-[9px] font-semibold uppercase tracking-wider text-white/45">
                              {a.label}
                            </p>
                            <p className="truncate text-sm font-bold text-white" title={a.value}>
                              {a.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={cn(
                        'block-fade-up rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 sm:px-4 sm:py-3',
                        bidPulse && 'block-bid-glow'
                      )}
                      style={{ animationDelay: '0.3s' }}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-200/80">
                        Current bid
                      </p>
                      <p className="text-4xl font-black tabular-nums text-amber-300 sm:text-5xl md:text-6xl">
                        {formatCurrency(bidAmount)}
                      </p>
                      {auctionState.current_team_name && (
                        <div className="mt-1.5 flex items-center gap-2">
                          {logoFor(auctionState.current_team_id, auctionState.current_team_name) && (
                            <img
                              src={logoFor(auctionState.current_team_id, auctionState.current_team_name)}
                              alt=""
                              className="h-8 w-8 rounded-full bg-white object-contain p-0.5 ring-1 ring-white/30"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          )}
                          <Badge className="bg-emerald-600 text-white">
                            Leading: {auctionState.current_team_name}
                          </Badge>
                        </div>
                      )}
                    </div>

                    {latestBids.length > 0 && (
                      <div
                        className="block-fade-up rounded-xl border border-white/10 bg-white/5 px-3 py-2"
                        style={{ animationDelay: '0.4s' }}
                      >
                        <p className="mb-1 text-[9px] font-semibold uppercase tracking-widest text-white/40">
                          Latest bids
                        </p>
                        <ul className="space-y-0.5 text-sm">
                          {latestBids.map((b, i) => (
                            <li
                              key={`${b.timestamp || i}-${b.amount}-${b.team_name}`}
                              className="flex justify-between gap-2 text-white/80"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {logoFor(b.team_id, b.team_name) && (
                                  <img
                                    src={logoFor(b.team_id, b.team_name)}
                                    alt=""
                                    className="h-5 w-5 shrink-0 rounded-full bg-white object-contain"
                                  />
                                )}
                                <span className="truncate">{b.team_name || 'Team'}</span>
                              </span>
                              <span className="shrink-0 font-bold tabular-nums text-amber-200">
                                {formatCurrency(b.amount)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/20 text-center">
                <Trophy className="mb-3 h-12 w-12 text-white/30" />
                <p className="text-xl text-white/70">No active player</p>
                <p className="mt-1 text-sm text-white/45">Waiting for the next player…</p>
              </div>
            )}
          </div>

          {/* Teams sidebar — no page scroll; internal scroll only if many teams */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/15 bg-black/30 p-3 lg:col-span-4">
            <h3 className="mb-2 flex shrink-0 items-center text-sm font-semibold text-white">
              <Target className="mr-1.5 h-4 w-4 text-red-300" />
              Team capacity
            </h3>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden pr-0.5">
              {teams.map((team) => (
                <div
                  key={team.team_id}
                  className={cn(
                    'rounded-lg border p-2',
                    team.risk_level === 'low' && 'border-emerald-500/40 bg-emerald-500/10',
                    team.risk_level === 'medium' && 'border-amber-500/40 bg-amber-500/10',
                    team.risk_level === 'high' && 'border-red-500/40 bg-red-500/10',
                    !team.risk_level && 'border-white/10 bg-white/5'
                  )}
                >
                  <div className="mb-0.5 flex justify-between gap-2">
                    <h4 className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-white">
                      {(convertGoogleDriveUrl(team.logo_url) || logoFor(team.team_id, team.team_name)) ? (
                        <img
                          src={convertGoogleDriveUrl(team.logo_url) || logoFor(team.team_id, team.team_name)}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded-full bg-white object-contain p-0.5"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[10px] font-black">
                          {(team.team_name || '?').charAt(0)}
                        </span>
                      )}
                      <span className="truncate">{team.team_name}</span>
                    </h4>
                    <span className="shrink-0 text-[10px] text-white/45">
                      {team.risk_level || ''}
                    </span>
                  </div>
                  <div className="space-y-0.5 text-[11px] text-white/70">
                    <div className="flex justify-between">
                      <span>Safe bid</span>
                      <span className="font-bold text-sky-300">
                        {formatCurrency(
                          team.max_safe_bid_with_buffer ?? team.max_safe_bid
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Remaining</span>
                      <span>
                        {formatCurrency(team.remaining_budget ?? team.remaining)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              {!teams.length && (
                <p className="py-6 text-center text-xs text-white/40">No team data yet</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </BroadcastShell>
  );
};

export default AuctionDisplay;
