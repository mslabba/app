import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import BroadcastShell from '@/components/broadcast/BroadcastShell';
import SoldOverlay from '@/components/broadcast/SoldOverlay';
import PlayerSpinner from '@/components/PlayerSpinner';
import { formatInr, usePublicLiveBoard } from '@/lib/publicLiveApi';
import { formatTimer, useAuctionCountdown } from '@/lib/auctionTimer';
import { getBoardTheme } from '@/lib/boardThemes';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { formatSerialLabel } from '@/utils/serialNumber';
import { normalizePlayerCardConfig } from '@/lib/playerCardConfig';
import PlayerCard from '@/components/PlayerCard';
import { cn } from '@/lib/utils';

const stateLabel = {
  waiting: 'Preparing',
  selected: 'On the block',
  bidding: 'Live bidding',
  sold: 'SOLD',
  unsold: 'UNSOLD',
  paused: 'Paused',
  completed: 'Auction complete',
  no_player: 'Waiting for next player',
  spinning: 'Selecting player…',
  loading: 'Connecting…',
};

export default function LivePlayerBoard() {
  const { publicToken } = useParams();
  const { data, error, loading, lastUpdated } = usePublicLiveBoard(
    publicToken,
    'player',
    1500
  );
  const [bidPulse, setBidPulse] = useState(false);
  const [prevBid, setPrevBid] = useState(null);

  const auction = data?.auction || {};
  const player = data?.player;
  const display = data?.display_state || 'no_player';
  const bid = auction.current_bid ?? player?.base_price;

  // Display-board template (issue #95) — stored on the event, carried by
  // the public payload; Midnight is the shipped look.
  const theme = getBoardTheme(data?.event?.board_theme);

  useEffect(() => {
    if (bid == null) return;
    if (prevBid != null && bid !== prevBid) {
      setBidPulse(true);
      const t = setTimeout(() => setBidPulse(false), 600);
      return () => clearTimeout(t);
    }
    setPrevBid(bid);
  }, [bid, prevBid]);

  useEffect(() => {
    if (bid != null) setPrevBid(bid);
  }, [bid]);

  const secondsLeft = useAuctionCountdown(
    auction.timer_started_at,
    auction.timer_duration,
    data?.server_time
  );

  const showTimer =
    player &&
    display !== 'sold' &&
    display !== 'unsold' &&
    display !== 'waiting' &&
    display !== 'no_player' &&
    auction.timer_started_at &&
    secondsLeft != null;

  const photoSrc = convertGoogleDriveUrl(player?.photo_url);
  const status = (auction.status || '').toLowerCase();
  const showSoldFrame = display === 'sold' || display === 'unsold';
  const spin = auction.spin;
  // Latch spin session so polling re-renders don't remount/restart the wheel
  const latchedSpinRef = useRef(null);
  const [latchedSpin, setLatchedSpin] = useState(null);
  useEffect(() => {
    const active =
      spin?.winner_id && Array.isArray(spin?.players) && spin.players.length >= 2;
    if (active) {
      const key = `${spin.winner_id}|${spin.started_at || ''}`;
      if (latchedSpinRef.current?.key !== key) {
        // Snapshot once per spin — freeze players array so polls can't restart animation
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
    // Spin ended on server — keep local wheel until full animation window (~10.5s)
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
  const latestBids = Array.isArray(auction.bid_history)
    ? [...auction.bid_history].slice(-2).reverse()
    : [];

  if (loading && !data) {
    return (
      <BroadcastShell>
        <div className="flex flex-1 items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-2 border-white/20 border-t-red-500" />
        </div>
      </BroadcastShell>
    );
  }

  if (error && !data) {
    return (
      <BroadcastShell>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <p className="text-xl font-bold">Broadcast unavailable</p>
          <p className="max-w-md text-sm text-white/55">{error}</p>
        </div>
      </BroadcastShell>
    );
  }

  return (
    <BroadcastShell
      event={data?.event}
      sponsors={data?.sponsors}
      theme={theme}
      footerLeft={error ? `Warning: ${error}` : stateLabel[display] || display}
      footerRight={
        lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : undefined
      }
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {showSpin && latchedSpin?.winner_id && (
          <PlayerSpinner
            key={latchedSpinRef.current?.key || latchedSpin.winner_id}
            players={latchedSpin.players}
            winnerId={latchedSpin.winner_id}
            spinKey={latchedSpin.started_at || latchedSpin.winner_id}
          />
        )}
        {showSoldFrame && player && !showSpin && (
          <SoldOverlay
            key={`${player.id || player.name}-${display}-${player.sold_price ?? bid}`}
            type={display === 'unsold' ? 'unsold' : 'sold'}
            playerName={player.name}
            teamName={player.sold_to_team_name || auction.current_team_name}
            price={player.sold_price ?? bid}
            photoUrl={photoSrc}
            playerNumber={player.serial_number}
          />
        )}

        <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest sm:text-xs',
              display === 'sold' && 'bg-emerald-500 text-white',
              display === 'unsold' && 'bg-slate-500 text-white',
              display === 'bidding' && 'bg-red-600 text-white',
              display === 'paused' && 'bg-amber-500 text-black',
              display === 'completed' && 'bg-sky-600 text-white',
              !['sold', 'unsold', 'bidding', 'paused', 'completed'].includes(display) &&
                'bg-white/10 text-white/80 ring-1 ring-white/15'
              )}
            >
              {stateLabel[display] || status || 'Live'}
            </span>
            {player?.serial_number != null && (
              <span
                className="block-fade-up rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold tracking-wide text-white ring-1 ring-white/20 sm:text-xs"
                style={{ animationDelay: '0.06s' }}
              >
                {formatSerialLabel(player.serial_number)}
              </span>
            )}
          </span>
          {showTimer && (
            <span
              className={cn(
                'rounded-xl px-4 py-1.5 font-mono text-2xl font-bold tabular-nums ring-1 sm:text-3xl',
                secondsLeft <= 10
                  ? 'bg-red-600/50 text-white ring-red-400/60'
                  : 'bg-white/10 text-white ring-white/20'
              )}
            >
              {formatTimer(secondsLeft)}
            </span>
          )}
        </div>

        {(display === 'waiting' ||
          display === 'no_player' ||
          display === 'completed' ||
          display === 'paused') &&
          !player && (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="text-2xl font-bold text-white/80 sm:text-4xl">
                {display === 'completed'
                  ? 'Auction complete'
                  : display === 'paused'
                    ? 'Auction paused'
                    : 'Waiting for next player'}
              </p>
              <p className="text-sm text-white/45">Stand by</p>
            </div>
          )}

        {player && !showSoldFrame && (
          <div
            key={player.id || player.name}
            className="block-enter flex min-h-0 flex-1 flex-col justify-center gap-3 overflow-hidden"
          >
            {/* Player card from the uploaded template (issue #92) —
                same card + config as the PDF export. */}
            <div className="mx-auto w-full max-w-5xl shrink-0">
              <PlayerCard
                player={player}
                leagueName={data?.event?.name}
                leagueLogoUrl={data?.event?.logo_url}
                categoryName={player.category_name}
                currentBid={bid}
                config={normalizePlayerCardConfig(data?.event?.player_card_config)}
                photoSrc={photoSrc}
                bidPulse={bidPulse}
                hideHeader
              />
            </div>

            {latestBids.length > 0 && (
              <div className="block-fade-up mx-auto w-full max-w-5xl shrink-0 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <p className="mb-1 text-[9px] font-semibold uppercase tracking-widest text-white/40">
                  Latest bids
                </p>
                <ul className="space-y-0.5">
                  {latestBids.map((b, i) => (
                    <li
                      key={`${b.timestamp || i}-${b.amount}-${b.team_name}`}
                      className="flex justify-between gap-2 text-sm"
                    >
                      <span className="truncate text-white/75">{b.team_name || 'Team'}</span>
                      <span
                        className="shrink-0 font-bold tabular-nums"
                        style={{ color: theme.accent }}
                      >
                        {formatInr(b.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </BroadcastShell>
  );
}
