// Full-screen board player view (display-board redesign).
//
// Two looks, driven by the event's `player_card_config` (`cardConfig`
// prop, normalised by `normalizePlayerCardConfig` — an event that
// never picked a template gets Classic):
//
//   Classic (default): the layout the board shipped with — three
//     columns, filling its parent below the BoardTopBar:
//       LEFT (~30%): serial cyan box ABOVE the square photo frame,
//         photo with `object-contain` (never stretched, never
//         cropped) on a navy filler.
//       MIDDLE (flex-1): role pill + category badge, big player
//         name (uppercase, wraps to at most 2 lines), speciality in
//         cyan below the name when present, stats row via
//         `extractCardStats`.
//       RIGHT blue panel (~28%, deep blue): CURRENT BID + huge
//         price, LEADING TEAM + OPENING PRICE when bids exist;
//         OPENING PRICE + huge price + an "AWAITING FIRST BID" box
//         when no bid exists yet.
//     This branch is untouched by the Stadium work — classic events
//     render exactly as before.
//
//   Stadium: the same three-column board, re-skinned in the Stadium
//     player-card visual language — the floodlit stadium photo with
//     an accent duotone wash behind everything, the selected
//     colourway's accent on the serial pill, the role/category pill
//     borders, the stats row and the photo frame's glow, the
//     batting-style banner under the name, and the bid panel as a
//     dark translucent panel with accent labels/dividers. The stats
//     row is matches/runs/wickets only (no strike rate), like the
//     16:9 card, and the photo fills its frame (`object-cover`).
//     Adaptations to the board, stated plainly: the board is a
//     full-screen live display, not a 16:9 card, so the card itself
//     is NOT embedded — the board keeps its own three-column layout
//     and its own square photo frame; and the live CURRENT BID still
//     shows in the right panel, because the card's "opening price
//     only" rule is a print/16:9 rule, not a live-board rule. The
//     card's field toggles are honoured in Stadium mode (photo,
//     serial, role, category, name, each stat, opening price); the
//     current bid is live state, not a card field, so it always
//     shows. When no batting style is stored the banner is omitted
//     and the speciality line shows instead, so no information is
//     lost for players without a stored style.
//
// Props are normalized primitives so both boards can use this view —
// nothing is fetched inside. `serial` is the already-formatted serial
// string (e.g. "001"); the stored `player.serial_number` is NOT read
// here, so the serial renders exactly once.
import {
  extractCardStats,
  getBattingStyle,
  getStadiumCardTheme,
  normalizePlayerCardConfig,
} from '../../lib/playerCardConfig';
import { STAT_ICONS } from '../StadiumPlayerCard';
import { getSharpPhotoUrl } from '../../utils/imageUtils';

const formatInr = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount));
};

function ShieldFallback({ className }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden
    >
      <path
        strokeLinejoin="round"
        d="M12 2.5 20 5.5v6c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10v-6l8-3Z"
      />
      <path strokeLinecap="round" d="M8.5 12.5 11 15l4.5-5.5" />
    </svg>
  );
}

export default function BoardPlayerView({
  player,
  serial,
  categoryName,
  currentBid,
  basePrice,
  hasBids,
  leadingTeam,
  cardConfig,
}) {
  const cfg = normalizePlayerCardConfig(cardConfig);
  const isStadium = cfg.template === 'stadium';
  const theme = getStadiumCardTheme(cfg.stadiumTheme);
  const stats = extractCardStats(player);
  const category = categoryName ?? player?.category_name;
  const role = player?.position;
  const specialty = Array.isArray(player?.specialities)
    ? player.specialities.filter(Boolean).join(', ')
    : player?.specialty || player?.speciality || player?.specialities || null;
  const sharpPhotoSrc = getSharpPhotoUrl(player?.photo_url);
  const bidPrice = formatInr(currentBid);
  const openingPrice = formatInr(basePrice ?? player?.base_price);
  const name = player?.name ? String(player.name).toUpperCase() : null;

  if (isStadium) {
    // The card's stats row is matches / runs / wickets only.
    const stadiumStats = extractCardStats(player, cfg).filter((s) =>
      ['matches', 'runs', 'wickets'].includes(s.key)
    );
    const battingStyle = getBattingStyle(player);
    const showOpeningPrice = cfg.showBasePrice && openingPrice != null;
    return (
      <div
        data-testid="board-player-view"
        data-theme={theme.id}
        className="relative flex h-full w-full overflow-hidden text-white"
        style={{
          backgroundImage: "url('/images/player-card-stadium-bg.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        {/* Accent duotone wash over the stadium photo, then a dark
            gradient so the text stays readable — same treatment as
            the 16:9 StadiumPlayerCard. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: `linear-gradient(115deg, ${theme.tint} 0%, rgba(3, 6, 18, 0.55) 45%, rgba(3, 6, 18, 0.88) 100%)`,
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(2, 5, 16, 0.72) 0%, rgba(2, 5, 16, 0.25) 55%, rgba(2, 5, 16, 0.15) 100%)',
          }}
        />
        <div
          className="relative flex h-full w-full"
          style={{ fontSize: 'clamp(14px, 1.6vw, 32px)' }}
        >
          {/* LEFT: serial pill above the photo frame */}
          <div className="relative flex h-full w-[30%] shrink-0 flex-col items-center justify-center gap-[0.6em] px-[1.2%]">
            {cfg.showSerial && serial != null && (
              <span
                className="rounded-md px-[0.6em] py-[0.3em] text-[0.95em] font-black leading-none"
                style={{
                  backgroundColor: theme.accent,
                  color: theme.onAccent,
                  boxShadow: `0 0 18px ${theme.glow}`,
                }}
              >
                {serial}
              </span>
            )}
            {cfg.showPhoto && (
              <div
                className="relative aspect-square w-full overflow-hidden rounded-xl border-2"
                style={{
                  borderColor: theme.accent,
                  boxShadow: `0 0 28px ${theme.glow}`,
                  background: `linear-gradient(180deg, ${theme.tint}, rgba(3, 6, 18, 0.9))`,
                }}
              >
                {sharpPhotoSrc ? (
                  <img
                    src={sharpPhotoSrc}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0a1e4e] to-[#040b26] text-[3.5em] font-black text-white/25">
                    {(player?.name || '?').charAt(0)}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MIDDLE: pills, name, batting banner, stats */}
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.45em] px-[4%] py-[3%]">
            {((cfg.showRole && role) || (cfg.showCategory && category)) && (
              <div className="flex flex-wrap items-center gap-2">
                {cfg.showRole && role && (
                  <span
                    className="inline-block rounded-full border-2 px-3 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white"
                    style={{ borderColor: theme.accent }}
                  >
                    {String(role).toUpperCase()}
                  </span>
                )}
                {cfg.showCategory && category && (
                  <span
                    className="rounded-lg border-2 bg-white/5 px-2.5 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white"
                    style={{ borderColor: theme.accent }}
                  >
                    {category}
                  </span>
                )}
              </div>
            )}

            {cfg.showName && name && (
              <h2 className="line-clamp-2 break-words text-[2.6em] font-black uppercase leading-none tracking-tight">
                {name}
              </h2>
            )}

            {battingStyle ? (
              <div className="flex items-center">
                <span
                  className="px-[0.9em] py-[0.35em] text-[1.35em] font-black uppercase leading-none tracking-[0.18em]"
                  style={{
                    backgroundColor: theme.accent,
                    color: theme.onAccent,
                    clipPath: 'polygon(0 0, 100% 0, 92% 100%, 0 100%)',
                  }}
                >
                  {battingStyle}
                </span>
                <span aria-hidden className="ml-[0.4em] flex gap-[0.18em]">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="inline-block h-[1.15em] w-[0.28em]"
                      style={{ backgroundColor: theme.accent, transform: 'skewX(-22deg)' }}
                    />
                  ))}
                </span>
              </div>
            ) : (
              specialty && (
                <p className="text-[1.05em] font-semibold text-white/85">
                  {specialty}
                </p>
              )
            )}

            {stadiumStats.length > 0 && (
              <div
                className="grid rounded-[0.9em] border-2 py-[0.5em]"
                style={{
                  gridTemplateColumns: `repeat(${stadiumStats.length}, minmax(0, 1fr))`,
                  borderColor: theme.accent,
                }}
              >
                {stadiumStats.map((s, idx) => {
                  const Icon = STAT_ICONS[s.key];
                  return (
                    <div
                      key={s.key}
                      className="min-w-0 px-1 text-center"
                      style={
                        idx > 0
                          ? { borderLeft: `1px solid ${theme.accent}66` }
                          : undefined
                      }
                    >
                      {Icon && (
                        <Icon className="mx-auto h-[1.25em] w-[1.25em] text-white/85" />
                      )}
                      <p
                        className="truncate text-[1.7em] font-black tabular-nums leading-tight"
                        style={{ color: theme.accent }}
                      >
                        {s.value}
                      </p>
                      <p className="truncate text-[0.72em] font-bold uppercase tracking-wider text-white">
                        {s.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT: bid panel — dark translucent, accent labels.
              Live state, same as Classic: the current bid still shows
              when bids exist; the opening price only when no bid yet
              (or as a line under the leading team). Unlike the 16:9
              card there is no photo-off price fallback here — the
              panel already carries the opening price. */}
          <div
            className="flex h-full w-[28%] shrink-0 flex-col justify-center gap-[1em] px-[3%] py-[3%]"
            style={{
              background: 'rgba(4, 16, 38, 0.88)',
              borderLeft: `2px solid ${theme.accent}`,
            }}
          >
            {hasBids ? (
              <>
                <div>
                  <p
                    className="text-[1.1em] font-black uppercase tracking-wider"
                    style={{ color: theme.accent }}
                  >
                    CURRENT BID
                  </p>
                  {bidPrice != null && (
                    <p className="truncate text-[2.4em] font-black tabular-nums leading-tight text-white">
                      {bidPrice}
                    </p>
                  )}
                </div>
                <div
                  aria-hidden
                  className="border-t"
                  style={{ borderColor: theme.accent, opacity: 0.6 }}
                />
                {leadingTeam && (
                  <>
                    <div>
                      <p
                        className="text-[1.1em] font-black uppercase tracking-wider"
                        style={{ color: theme.accent }}
                      >
                        LEADING TEAM
                      </p>
                      <div className="mt-[0.4em] flex items-center gap-3">
                        {leadingTeam.logoUrl ? (
                          <img
                            src={leadingTeam.logoUrl}
                            alt=""
                            className="h-[2.2em] w-[2.2em] shrink-0 rounded object-contain"
                          />
                        ) : (
                          <ShieldFallback className="h-[2.2em] w-[2.2em] shrink-0 text-white" />
                        )}
                        <span className="text-[1.5em] font-black uppercase leading-tight">
                          {String(leadingTeam.name).toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <div
                      aria-hidden
                      className="border-t"
                      style={{ borderColor: theme.accent, opacity: 0.6 }}
                    />
                  </>
                )}
                {showOpeningPrice && (
                  <p className="text-[1.1em] font-bold uppercase tracking-wider text-white">
                    OPENING PRICE {openingPrice}
                  </p>
                )}
              </>
            ) : (
              <>
                {showOpeningPrice && (
                  <div>
                    <p
                      className="text-[1.1em] font-black uppercase tracking-wider"
                      style={{ color: theme.accent }}
                    >
                      OPENING PRICE
                    </p>
                    <p className="truncate text-[2.4em] font-black tabular-nums leading-tight text-white">
                      {openingPrice}
                    </p>
                  </div>
                )}
                {showOpeningPrice && (
                  <div
                    aria-hidden
                    className="border-t"
                    style={{ borderColor: theme.accent, opacity: 0.6 }}
                  />
                )}
                <div
                  className="rounded-lg border bg-white/5 px-3 py-[0.6em] text-center text-[1.2em] font-black uppercase tracking-wider text-white"
                  style={{ borderColor: theme.accent }}
                >
                  AWAITING FIRST BID
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="board-player-view"
      className="flex h-full w-full overflow-hidden bg-[#040b26] text-white"
      style={{
        background:
          'linear-gradient(115deg, #040b26 0%, #071638 55%, #0a1e4e 100%)',
      }}
    >
      <div
        className="relative flex h-full w-full"
        style={{ fontSize: 'clamp(14px, 1.6vw, 32px)' }}
      >
        {/* LEFT: serial above the square photo frame */}
        <div className="relative flex h-full w-[30%] shrink-0 flex-col items-center justify-center gap-[0.6em] px-[1.2%]">
          {serial != null && (
            <span className="rounded-md bg-cyan-400 px-[0.6em] py-[0.3em] text-[0.95em] font-black leading-none text-[#041026] shadow-lg">
              {serial}
            </span>
          )}
          <div className="relative aspect-square w-full overflow-hidden rounded-xl border-2 border-cyan-400/70 bg-[#0a1e4e] shadow-[0_0_28px_rgba(34,211,238,0.22)]">
            {sharpPhotoSrc ? (
              <img
                src={sharpPhotoSrc}
                alt=""
                className="h-full w-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0a1e4e] to-[#040b26] text-[3.5em] font-black text-white/25">
                {(player?.name || '?').charAt(0)}
              </div>
            )}
          </div>
        </div>

        {/* MIDDLE: role + category, name, speciality, stats */}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.45em] px-[4%] py-[3%]">
          {(role || category) && (
            <div className="flex flex-wrap items-center gap-2">
              {role && (
                <span className="inline-block rounded-full border border-sky-300/70 px-3 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white">
                  {String(role).toUpperCase()}
                </span>
              )}
              {category && (
                <span className="rounded-lg border border-white/60 bg-white/5 px-2.5 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white">
                  {category}
                </span>
              )}
            </div>
          )}

          {name && (
            <h2 className="line-clamp-2 break-words text-[2.6em] font-black uppercase leading-none tracking-tight">
              {name}
            </h2>
          )}

          {specialty && (
            <p className="text-[1.05em] font-semibold text-cyan-200/90">
              {specialty}
            </p>
          )}

          {stats.length > 0 && (
            <div
              className="grid divide-x divide-cyan-400/40 border-y-2 border-cyan-400/70 py-[0.5em]"
              style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}
            >
              {stats.map((s) => (
                <div key={s.key} className="min-w-0 px-1 text-center first:pl-0 last:pr-0">
                  <p className="truncate text-[1.7em] font-black tabular-nums leading-tight">
                    {s.value}
                  </p>
                  <p className="truncate text-[0.72em] font-bold uppercase tracking-wider text-cyan-300">
                    {s.label}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT: blue bid panel */}
        <div className="flex h-full w-[28%] shrink-0 flex-col justify-center gap-[1em] bg-[#1e40af] px-[3%] py-[3%]">
          {hasBids ? (
            <>
              <div>
                <p className="text-[1.1em] font-black uppercase tracking-wider text-cyan-300">
                  CURRENT BID
                </p>
                {bidPrice != null && (
                  <p className="truncate text-[2.4em] font-black tabular-nums leading-tight text-white">
                    {bidPrice}
                  </p>
                )}
              </div>
              <div aria-hidden className="border-t border-cyan-300/60" />
              {leadingTeam && (
                <>
                  <div>
                    <p className="text-[1.1em] font-black uppercase tracking-wider text-cyan-300">
                      LEADING TEAM
                    </p>
                    <div className="mt-[0.4em] flex items-center gap-3">
                      {leadingTeam.logoUrl ? (
                        <img
                          src={leadingTeam.logoUrl}
                          alt=""
                          className="h-[2.2em] w-[2.2em] shrink-0 rounded object-contain"
                        />
                      ) : (
                        <ShieldFallback className="h-[2.2em] w-[2.2em] shrink-0 text-white" />
                      )}
                      <span className="text-[1.5em] font-black uppercase leading-tight">
                        {String(leadingTeam.name).toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <div aria-hidden className="border-t border-cyan-300/60" />
                </>
              )}
              {openingPrice != null && (
                <p className="text-[1.1em] font-bold uppercase tracking-wider text-white">
                  OPENING PRICE {openingPrice}
                </p>
              )}
            </>
          ) : (
            <>
              <div>
                <p className="text-[1.1em] font-black uppercase tracking-wider text-cyan-300">
                  OPENING PRICE
                </p>
                {openingPrice != null && (
                  <p className="truncate text-[2.4em] font-black tabular-nums leading-tight text-white">
                    {openingPrice}
                  </p>
                )}
              </div>
              <div aria-hidden className="border-t border-cyan-300/60" />
              <div className="rounded-lg border border-cyan-300/70 bg-white/5 px-3 py-[0.6em] text-center text-[1.2em] font-black uppercase tracking-wider text-white">
                AWAITING FIRST BID
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
