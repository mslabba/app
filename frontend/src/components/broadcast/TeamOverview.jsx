// Pure presentational team overview for the display board.
// Dark navy + cyan LED-wall look, matching the TEAM OVERVIEW mockup:
// big cyan title, a table (TEAM | PURSE LEFT | SLOTS LEFT) with one
// row per team, and a "LATEST SALE" ticker along the bottom.
//
// No data fetching here — the boards pass `teams` and `latestSale` in.
// Fills its parent (h-full w-full flex column); the boards place it in
// the content area below the top bar. Type is sized in em off a
// clamp() base font so it scales with the wall, like PlayerCard.

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function formatPurse(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return '\u2014';
  return inr.format(Number(amount));
}

function formatSlotsLeft(team) {
  if (typeof team?.slots_remaining === 'number') return String(team.slots_remaining);
  // No squad cap (null/0) means slots are unlimited — nothing to count.
  if (team?.max_squad_size == null || team.max_squad_size === 0) return '\u2014';
  if (typeof team?.players_count === 'number') {
    return String(team.max_squad_size - team.players_count);
  }
  return '\u2014';
}

/** Shield fallback when a team has no logo (same path as PlayerCard). */
function ShieldFallback() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[1.6em] w-[1.6em] shrink-0 text-cyan-300"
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

export default function TeamOverview({ teams = [], latestSale = null }) {
  const salePrice =
    latestSale?.price == null || Number.isNaN(Number(latestSale.price))
      ? null
      : inr.format(Number(latestSale.price));

  return (
    <div
      data-testid="team-overview"
      className="flex h-full w-full flex-col bg-[#040b26] text-white"
      style={{
        background:
          'linear-gradient(115deg, #040b26 0%, #071638 55%, #0a1e4e 100%)',
      }}
    >
      <div
        className="flex min-h-0 flex-1 flex-col px-[3%] py-[2%]"
        style={{ fontSize: 'clamp(10px, 1.9vw, 30px)' }}
      >
        <h2 className="text-center text-[2.4em] font-black uppercase leading-tight tracking-wide text-[#22d3ee]">
          TEAM OVERVIEW
        </h2>

        <div className="mt-[0.8em] flex min-h-0 flex-1 flex-col">
          {/* Cyan header row */}
          <div className="grid shrink-0 grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] items-center bg-[#22d3ee] px-[1.5%] py-[0.45em] text-[1.15em] font-black uppercase tracking-wide text-[#041026]">
            <span>TEAM</span>
            <span className="text-center">PURSE LEFT</span>
            <span className="text-center">SLOTS LEFT</span>
          </div>

          {/* One row per team */}
          <div className="flex min-h-0 flex-1 flex-col justify-evenly">
            {teams.map((team) => (
              <div
                key={team?.id ?? team?.name}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] items-center border-b border-cyan-400/40 px-[1.5%] py-[0.5em]"
              >
                <span className="flex min-w-0 items-center gap-[0.8em]">
                  {team?.logo_url ? (
                    <img
                      src={team.logo_url}
                      alt=""
                      className="h-[1.6em] w-[1.6em] shrink-0 object-contain"
                    />
                  ) : (
                    <ShieldFallback />
                  )}
                  <span className="truncate text-[1.35em] font-black uppercase leading-tight tracking-wide">
                    {(team?.name || '').toUpperCase()}
                  </span>
                </span>
                <span className="text-center text-[1.35em] font-black tabular-nums leading-tight">
                  {formatPurse(team?.remaining)}
                </span>
                <span className="text-center text-[1.35em] font-black tabular-nums leading-tight">
                  {formatSlotsLeft(team)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Latest-sale ticker — only when there is a sale to show. */}
      {latestSale && (
        <div
          data-testid="latest-sale-ticker"
          className="flex shrink-0 items-stretch border-t border-cyan-400/40 text-[clamp(10px,1.9vw,30px)]"
        >
          <span
            className="flex items-center bg-[#22d3ee] px-[1.2em] py-[0.45em] text-[1.15em] font-black uppercase tracking-wide text-[#041026]"
            style={{
              clipPath: 'polygon(0 0, calc(100% - 0.6em) 0, 100% 50%, calc(100% - 0.6em) 100%, 0 100%)',
            }}
          >
            LATEST SALE
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-[0.5em] overflow-hidden px-[1em] py-[0.45em] text-[1.15em] font-black uppercase leading-tight tracking-wide">
            <span className="truncate">{(latestSale.playerName || '').toUpperCase()}</span>
            <span aria-hidden className="shrink-0 text-cyan-300">
              {'\u2022'}
            </span>
            <span className="truncate">{(latestSale.teamName || '').toUpperCase()}</span>
            {salePrice != null && (
              <>
                <span aria-hidden className="shrink-0 text-cyan-300">
                  {'\u2022'}
                </span>
                <span className="shrink-0 tabular-nums">{salePrice}</span>
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
