// Relative imports (not `@/…`): this component is covered by Jest
// tests, and the repo's Jest config does not map the `@/` webpack
// alias (existing `@/` imports in tested files are mocked there).
import {
  extractCardStats,
  getBattingStyle,
  getStadiumCardTheme,
  normalizePlayerCardConfig,
} from '../lib/playerCardConfig';
import { formatSerialNumber } from '../utils/serialNumber';
import { getSharpPhotoUrl } from '../utils/imageUtils';
import { cn } from '../lib/utils';

const formatPrice = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return `₹${Number(amount).toLocaleString('en-IN')}`;
};

// Small line icons for the stats row, as in the shared design.
function BallIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" d="M7.5 6.5c3 2.2 4.5 6 4.5 10.5M16.5 6.5c-3 2.2-4.5 6-4.5 10.5" />
    </svg>
  );
}

function BatsIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M5.5 3.5 14 12M14 12l2.5 2.5M14 12l-3.5 5.5" />
      <path d="M18.5 3.5 10 12M10 12l-2.5 2.5M10 12l3.5 5.5" />
    </svg>
  );
}

function StumpsIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M7 21V9M12 21V9M17 21V9M5.5 5.5h4M14.5 5.5h4" />
    </svg>
  );
}

export const STAT_ICONS = { matches: BallIcon, runs: BatsIcon, wickets: StumpsIcon };

/**
 * Stadium player-card template (Dec 2026, WhatsApp-shared design).
 *
 * 16:9 landscape card on the floodlit stadium photo
 * (`/images/player-card-stadium-bg.jpg`), duotoned per colourway.
 * Left: serial pill, role pill, category pill, huge name, the
 * batting-style banner ("RIGHT HAND" on an accent slash bar), and a
 * three-stat row (matches / runs / wickets) in a rounded outline
 * box. Right: the photo in a tall rounded frame with an accent
 * border and glow, with the opening price overlaid at the bottom of
 * the frame.
 *
 * Differences from the Classic template, by design: the photo fills
 * its frame (`object-cover` — the design crops to the portrait
 * frame, where Classic fits the whole photo), there is no
 * PowerAuction header / league-badge row, the speciality line is not
 * shown, the stats row is matches/runs/wickets only (no strike
 * rate), and only the opening (base) price shows — never the live
 * current bid. That last rule is for this 16:9 card and the PDF
 * export; the display board adapts the same visual language but
 * still shows the live current bid in its bid panel (see
 * BoardPlayerView). Every field still honours the same `config`
 * toggles; the batting banner only renders when a batting style is
 * stored on the player (`extra_fields.batting_style` /
 * `batting_style`) — there is no batting-style column on the Player
 * model, so a player without one gets no banner rather than an
 * invented value.
 *
 * `baseFontMax` caps the card's base font size (the whole card is
 * sized in em off it), mirroring PlayerCard: 16px in the Event
 * Settings preview, larger on the display board.
 */
export default function StadiumPlayerCard({
  player,
  categoryName,
  config,
  photoSrc,
  baseFontMax = 16,
  className,
}) {
  const cfg = normalizePlayerCardConfig(config);
  const theme = getStadiumCardTheme(cfg.stadiumTheme);
  // The design's stats row is matches / runs / wickets only — the
  // strike-rate stat stays a Classic-template field.
  const stats = extractCardStats(player, cfg).filter((s) =>
    ['matches', 'runs', 'wickets'].includes(s.key)
  );
  const serial = formatSerialNumber(player?.serial_number);
  const category = categoryName ?? player?.category_name;
  const role = player?.position;
  const battingStyle = getBattingStyle(player);
  const basePrice = formatPrice(player?.base_price);
  const showPhoto = cfg.showPhoto;
  const showPrice = cfg.showBasePrice && basePrice != null;
  const sharpPhotoSrc = getSharpPhotoUrl(photoSrc);

  return (
    <div
      data-testid="player-card-stadium"
      data-theme={theme.id}
      className={cn(
        'relative aspect-video w-full overflow-hidden rounded-2xl text-white',
        className
      )}
      style={{
        backgroundImage: "url('/images/player-card-stadium-bg.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        boxShadow: `0 0 32px ${theme.glow}`,
      }}
    >
      {/* Accent duotone wash over the stadium photo, then a dark
          gradient so the left-column text stays readable. */}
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
        className="relative flex h-full"
        style={{ fontSize: `clamp(9px, 1.35vw, ${baseFontMax}px)` }}
      >
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.55em] px-[4%] py-[4%]">
          {(serial != null && cfg.showSerial) ||
          (cfg.showRole && role) ||
          (cfg.showCategory && category) ? (
            <div className="flex flex-wrap items-center gap-[0.6em]">
              {cfg.showSerial && serial != null && (
                <span
                  className="rounded-[0.45em] px-[0.7em] py-[0.35em] text-[1.25em] font-black leading-none"
                  style={{
                    backgroundColor: theme.accent,
                    color: theme.onAccent,
                    boxShadow: `0 0 18px ${theme.glow}`,
                  }}
                >
                  {serial}
                </span>
              )}
              {cfg.showRole && role && (
                <span
                  className="rounded-[0.45em] border-2 px-[0.7em] py-[0.3em] text-[1.05em] font-black uppercase leading-none tracking-wider text-white"
                  style={{ borderColor: theme.accent }}
                >
                  {role}
                </span>
              )}
              {cfg.showCategory && category && (
                <span
                  className="rounded-[0.45em] border-2 px-[0.7em] py-[0.3em] text-[1.05em] font-black uppercase leading-none tracking-wider text-white"
                  style={{ borderColor: theme.accent }}
                >
                  {category}
                </span>
              )}
            </div>
          ) : null}

          {cfg.showName && player?.name && (
            <h2 className="text-[2.7em] font-black uppercase leading-[0.95] tracking-tight">
              {player.name}
            </h2>
          )}

          {battingStyle && (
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
          )}

          {stats.length > 0 && (
            <div
              className="grid rounded-[0.9em] border-2 py-[0.55em]"
              style={{
                gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))`,
                borderColor: theme.accent,
              }}
            >
              {stats.map((s, idx) => {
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

          {!showPhoto && showPrice && (
            <div>
              <p className="text-[0.85em] font-bold uppercase tracking-wider text-white/85">
                Opening price
              </p>
              <p
                className="truncate text-[1.9em] font-black tabular-nums leading-tight"
                style={{ color: theme.accent }}
              >
                {basePrice}
              </p>
            </div>
          )}
        </div>

        {showPhoto && (
          <div className="relative h-full w-[35%] shrink-0 py-[4%] pr-[3.5%]">
            <div
              className="relative h-full w-full overflow-hidden rounded-[1em] border-2"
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
                <div
                  className="flex h-full w-full items-center justify-center text-[3.5em] font-black text-white/30"
                  style={{
                    background: `linear-gradient(180deg, ${theme.tint}, rgba(3, 6, 18, 0.9))`,
                  }}
                >
                  {(player?.name || '?').charAt(0)}
                </div>
              )}
              {showPrice && (
                <div className="absolute inset-x-0 bottom-0">
                  <div className="mx-[6%] flex justify-center">
                    <span
                      className="rounded-t-[0.3em] px-[0.8em] py-[0.25em] text-[0.95em] font-black uppercase leading-none tracking-wider"
                      style={{ backgroundColor: theme.accent, color: theme.onAccent }}
                    >
                      OPENING PRICE
                    </span>
                  </div>
                  <p className="truncate bg-[#041026]/95 px-2 py-[0.15em] text-center text-[1.9em] font-black tabular-nums leading-tight text-white">
                    {basePrice}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
