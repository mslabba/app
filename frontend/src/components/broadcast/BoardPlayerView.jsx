// Full-screen board player view (display-board redesign).
//
// A NEW layout — not the 16:9 PlayerCard template, which is not used
// here. Three columns, filling its parent below the BoardTopBar:
//
//   LEFT (~30%): serial cyan box ABOVE the square photo frame, reusing
//     the PlayerCard frame treatment: a square frame with a cyan border
//     + soft glow, photo with `object-contain` (never stretched, never
//     cropped) on a navy filler, photo URL via `getSharpPhotoUrl`.
//     The serial never overlaps the photo.
//   MIDDLE (flex-1): role pill + category badge, big player name
//     (uppercase, wraps to at most 2 lines), speciality in cyan below
//     the name when present, stats row via `extractCardStats`.
//   RIGHT blue panel (~28%, deep blue): CURRENT BID + huge price,
//     LEADING TEAM + OPENING PRICE when bids exist; OPENING PRICE +
//     huge price + an "AWAITING FIRST BID" box when no bid exists yet.
//
// Props are normalized primitives so both boards can use this view —
// nothing is fetched inside. `serial` is the already-formatted serial
// string (e.g. "001"); the stored `player.serial_number` is NOT read
// here, so the serial renders exactly once.
import { extractCardStats } from '../../lib/playerCardConfig';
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
}) {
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
