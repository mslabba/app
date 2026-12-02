// Relative imports (not `@/…`): this component is covered by Jest
// tests, and the repo's Jest config does not map the `@/` webpack
// alias.
import { formatSerialLabel } from '../../utils/serialNumber';
import { getSharpPhotoUrl } from '../../utils/imageUtils';
import { cn } from '../../lib/utils';
import { Shield, X } from 'lucide-react';

const formatPrice = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount));
};

/**
 * Full-screen SOLD / UNSOLD overlay for the display boards + control.
 *
 * Clean two-column layout matching the board mockups: the stored
 * serial in a cyan box above a square photo frame on the left, and
 * the player name, huge SOLD / UNSOLD word, team and price on the
 * right over diagonal blue stripes.
 *
 * The photo keeps the PlayerCard frame treatment — a square with a
 * cyan border and a soft glow, `object-contain` (never stretched,
 * never cropped) on a navy filler. The serial sits in its cyan box
 * above the frame, never overlapping it. Callers pass the RAW photo
 * URL; it is sharpened here via `getSharpPhotoUrl` (Drive w1600 /
 * Cloudinary w1600 / passthrough).
 *
 * Pass onDismiss on auction control so the operator can close it
 * manually; the boards render it without onDismiss.
 */
export default function SoldOverlay({
  type = 'sold',
  playerName,
  teamName,
  price,
  photoUrl,
  playerNumber,
  teamLogoUrl,
  className,
  onDismiss,
}) {
  const isSold = type === 'sold';
  const serialLabel = formatSerialLabel(playerNumber);
  const sharpPhotoUrl = getSharpPhotoUrl(photoUrl);
  const formattedPrice = isSold ? formatPrice(price) : null;

  return (
    <div
      className={cn(
        'absolute inset-0 z-40 overflow-hidden bg-[#040b26] text-white',
        onDismiss ? 'pointer-events-auto' : 'pointer-events-none',
        className
      )}
      style={{
        background:
          'linear-gradient(115deg, #040b26 0%, #071638 55%, #0a1e4e 100%)',
      }}
      role="status"
      aria-live="assertive"
    >
      {/* Diagonal blue stripes on the right side, as in the mockup */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'repeating-linear-gradient(115deg, transparent 0 140px, rgba(37, 99, 235, 0.35) 140px 210px, transparent 210px 420px)',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -right-16 h-96 w-96 rotate-45 bg-blue-600/25 blur-3xl"
      />

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="absolute right-4 top-4 z-50 flex items-center gap-2 rounded-full border border-white/25 bg-black/60 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          aria-label="Close sold animation"
        >
          <X className="h-4 w-4" />
          Close
        </button>
      )}

      <div className="relative z-10 flex h-full">
        {/* Left column: serial above the square photo frame */}
        <div className="flex w-[32%] shrink-0 flex-col items-center justify-center gap-4 px-[3%]">
          {serialLabel && (
            <span className="sold-fade-up rounded-md bg-cyan-400 px-4 py-2 text-xl font-black leading-none text-[#041026] shadow-lg sm:text-2xl">
              {serialLabel}
            </span>
          )}
          <div className="sold-fade-up relative aspect-square w-full overflow-hidden rounded-xl border-2 border-cyan-400/70 bg-[#0a1e4e] shadow-[0_0_28px_rgba(34,211,238,0.22)]">
            {sharpPhotoUrl ? (
              <img
                src={sharpPhotoUrl}
                alt=""
                className="h-full w-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0a1e4e] to-[#040b26] text-7xl font-black text-white/25">
                {(playerName || '?').charAt(0)}
              </div>
            )}
          </div>
        </div>

        {/* Right column: name, SOLD / UNSOLD, team, price */}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-5 px-[4%] py-[3%]">
          {playerName && (
            <p className="sold-fade-up truncate text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl md:text-6xl">
              {playerName}
            </p>
          )}

          <p
            className={cn(
              'sold-pop text-7xl font-black italic leading-none tracking-tighter sm:text-8xl md:text-9xl',
              isSold
                ? 'text-cyan-300 drop-shadow-[0_0_50px_rgba(34,211,238,0.45)]'
                : 'text-slate-200'
            )}
          >
            {isSold ? 'SOLD' : 'UNSOLD'}
          </p>

          {isSold && (
            <>
              <div
                className="sold-fade-up border-t-2 border-cyan-400/70"
                style={{ animationDelay: '0.12s' }}
                aria-hidden
              />

              {teamName && (
                <div
                  className="sold-fade-up flex items-center gap-4"
                  style={{ animationDelay: '0.2s' }}
                >
                  {teamLogoUrl ? (
                    <img
                      src={teamLogoUrl}
                      alt=""
                      className="h-16 w-16 shrink-0 object-contain sm:h-20 sm:w-20"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <Shield
                      className="h-16 w-16 shrink-0 text-cyan-300 sm:h-20 sm:w-20"
                      strokeWidth={1.8}
                      aria-hidden
                    />
                  )}
                  <span className="min-w-0 text-3xl font-black uppercase leading-tight tracking-tight sm:text-4xl md:text-5xl">
                    {teamName}
                  </span>
                </div>
              )}

              {formattedPrice != null && (
                <>
                  <div
                    className="sold-fade-up border-t-2 border-cyan-400/70"
                    style={{ animationDelay: '0.28s' }}
                    aria-hidden
                  />
                  <p
                    className="sold-fade-up truncate text-6xl font-black tabular-nums leading-none sm:text-7xl md:text-8xl"
                    style={{ animationDelay: '0.34s' }}
                  >
                    {formattedPrice}
                  </p>
                </>
              )}
            </>
          )}

          {onDismiss && (
            <div className="sold-fade-up" style={{ animationDelay: '0.45s' }}>
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-xl bg-white/15 px-6 py-2.5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/25"
              >
                Continue
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
