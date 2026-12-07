/**
 * Public live board (/live/:publicToken) — the full-screen board layout
 * from the board mockups. The player view honours the event's
 * `player_card_config` (Stadium template + colourway, Classic
 * default, carried by the public payload) — see BoardPlayerView; the
 * 16:9 PlayerCard component itself is only used by Event Settings
 * preview + the PDF export.
 *
 * The BroadcastShell header carries the mockup arrangement (event left,
 * PowerAuction right). Below it, one of two views, driven by the
 * auction state's `display_mode` ("player" | "teams", default
 * "player"), which arrives on the public player payload:
 *   - player: BoardPlayerView — square photo, middle (role pill +
 *     category badge, name, speciality, stats), right blue bid panel.
 *   - teams: TeamOverview — purse left / slots left per team + the
 *     latest-sale ticker (from the public teams payload).
 * The sold/unsold overlay is a transient moment that takes precedence
 * over either view; the random-pick spinner still covers the page.
 * The old status pill, countdown timer and latest-bids list are gone —
 * none of them is in the mockups.
 */
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import BroadcastShell from '@/components/broadcast/BroadcastShell';
import SoldOverlay from '@/components/broadcast/SoldOverlay';
import PlayerSpinner from '@/components/PlayerSpinner';
import BoardPlayerView from '@/components/broadcast/BoardPlayerView';
import TeamOverview from '@/components/broadcast/TeamOverview';
import { fetchLiveTeams, usePublicLiveBoard } from '@/lib/publicLiveApi';
import { getBoardTheme } from '@/lib/boardThemes';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { formatSerialNumber } from '@/utils/serialNumber';

// Teams table refresh while the teams view is on the wall.
const TEAMS_REFRESH_MS = 5000;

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
  const [teamsData, setTeamsData] = useState(null);

  const auction = data?.auction || {};
  const player = data?.player;
  const display = data?.display_state || 'no_player';
  const bid = auction.current_bid ?? player?.base_price;
  const displayMode = auction.display_mode || 'player';

  // Display-board template (issue #95) — stored on the event, carried by
  // the public payload; Midnight is the shipped look.
  const theme = getBoardTheme(data?.event?.board_theme);

  // Teams view: the teams payload (table + latest sale) is separate
  // from the player payload, so fetch it while the teams view is on.
  // The player poll keeps running — it carries display_mode.
  useEffect(() => {
    if (displayMode !== 'teams' || !publicToken) return undefined;
    let cancelled = false;
    const load = async () => {
      try {
        const next = await fetchLiveTeams(publicToken);
        if (!cancelled) setTeamsData(next);
      } catch (err) {
        // Keep the last good teams payload; the player poll still runs.
      }
    };
    load();
    const id = setInterval(load, TEAMS_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [displayMode, publicToken]);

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

  const hasBids = (auction.bid_history?.length || 0) > 0;
  const leadingTeam = auction.current_team_name
    ? {
        name: auction.current_team_name,
        logoUrl: auction.current_team_logo_url
          ? convertGoogleDriveUrl(auction.current_team_logo_url)
          : null,
      }
    : null;
  // Team logos may be Google Drive links — convert once for the table.
  const displayTeams = (teamsData?.teams || []).map((t) =>
    t?.logo_url ? { ...t, logo_url: convertGoogleDriveUrl(t.logo_url) } : t
  );
  // The teams payload's latest_sale is snake_case; TeamOverview takes
  // camelCase.
  const latestSale = teamsData?.latest_sale
    ? {
        playerName: teamsData.latest_sale.player_name,
        teamName: teamsData.latest_sale.team_name,
        price: teamsData.latest_sale.price,
      }
    : null;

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
            photoUrl={player?.photo_url}
            playerNumber={player.serial_number}
            teamLogoUrl={
              player?.sold_to_team_logo_url
                ? convertGoogleDriveUrl(player.sold_to_team_logo_url)
                : undefined
            }
          />
        )}

        {displayMode === 'teams' && !showSoldFrame ? (
          <TeamOverview teams={displayTeams} latestSale={latestSale} />
        ) : (display === 'waiting' ||
            display === 'no_player' ||
            display === 'completed' ||
            display === 'paused') &&
          !player &&
          !showSoldFrame ? (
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
        ) : player && !showSoldFrame ? (
          <BoardPlayerView
            key={player.id || player.name}
            player={player}
            serial={formatSerialNumber(player.serial_number)}
            categoryName={player.category_name}
            currentBid={bid}
            basePrice={player.base_price}
            hasBids={hasBids}
            leadingTeam={leadingTeam}
            cardConfig={data?.event?.player_card_config}
          />
        ) : null}
      </div>
    </BroadcastShell>
  );
}
