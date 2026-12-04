// Relative imports (not `@/…`): this component is covered by Jest
// tests, and the repo's Jest config does not map the `@/` webpack
// alias (existing `@/` imports in tested files are mocked there).
import { extractCardStats, normalizePlayerCardConfig } from '../lib/playerCardConfig';
import StadiumPlayerCard from './StadiumPlayerCard';
import { formatSerialNumber } from '../utils/serialNumber';
import { convertGoogleDriveUrl, getSharpPhotoUrl } from '../utils/imageUtils';
import { cn } from '../lib/utils';

const formatPrice = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return `₹${Number(amount).toLocaleString('en-IN')}`;
};

/**
 * Player card from the uploaded template (issue #92).
 *
 * Dark navy landscape 16:9 card: PowerAuction header top-left, league
 * badge top-right, big name, role pill, four-stat row, base price /
 * current bid in a blue box. Which fields show is driven by `config` —
 * the same config the organiser sets in Event Settings, and the same
 * one the PDF export uses. The serial is the STORED serial_number
 * (issue #91), formatted zero-padded to three digits; it is never
 * recomputed here.
 *
 * The photo sits in a square frame with a cyan border and a soft glow
 * (the digital look) — `object-contain`, never stretched and never
 * cropped, on a navy filler so a portrait or landscape photo both fit.
 * The serial sits in a cyan box above the photo, never overlapping it;
 * it only falls back to the content row when the photo is hidden. The
 * player's speciality (player.specialty) shows under the name whenever
 * the player has one.
 *
 * Prices render in rupees (₹) — the app stores base/current prices in
 * rupees, where the template mock shows "PTS".
 *
 * `baseFontMax` caps the card's base font size (the whole card is sized
 * in em off it). It defaults to 16px — the Event Settings preview size.
 * The full-screen display board passes 32 so the card's text scales up
 * with the wall instead of staying preview-sized inside a huge card.
 *
 * `leagueLogoUrl` is the event/auction logo, shown next to the league
 * name on the top-right when the league badge is enabled. The
 * PowerAuction logo (top-left) is the app's own mark.
 *
 * `hideHeader` drops the card's own header row — the display boards
 * pass it, because they put PowerAuction (top-left) and the event
 * (top-right) in a page header above the card instead of in the
 * middle of the page.
 */
export default function PlayerCard({
  player,
  leagueName,
  leagueLogoUrl,
  categoryName,
  currentBid,
  config,
  photoSrc,
  bidPulse = false,
  baseFontMax = 16,
  hideHeader = false,
  className,
}) {
  const cfg = normalizePlayerCardConfig(config);
  // Stadium template: a separate 16:9 design (floodlit stadium
  // background, pills + batting banner, photo + opening price). The
  // Classic template below is untouched and stays the default —
  // events that never picked a template render exactly as before.
  if (cfg.template === 'stadium') {
    return (
      <StadiumPlayerCard
        player={player}
        categoryName={categoryName}
        config={cfg}
        photoSrc={photoSrc}
        baseFontMax={baseFontMax}
        className={className}
      />
    );
  }
  const stats = extractCardStats(player, cfg);
  const serial = formatSerialNumber(player?.serial_number);
  const category = categoryName ?? player?.category_name;
  const role = player?.position;
  const specialty = Array.isArray(player?.specialities)
    ? player.specialities.filter(Boolean).join(', ')
    : player?.specialty || player?.speciality || player?.specialities || null;
  const basePrice = formatPrice(player?.base_price);
  const bid = formatPrice(currentBid ?? player?.current_price ?? player?.sold_price);
  const showHeaderRow = cfg.showHeader || cfg.showLeagueBadge;
  const showPrices = (cfg.showBasePrice && basePrice != null) || (cfg.showCurrentBid && bid != null);
  const showPhoto = cfg.showPhoto;
  // Serial sits above the photo when the photo is shown; it only falls
  // back to the content row when there is no photo to put it over.
  const serialOnPhoto = showPhoto && cfg.showSerial && serial != null;
  // Serve the photo at board size: a Drive w400 / untransformed original
  // upscales and looks soft in the card's photo slot. (Google never
  // serves wider than the original, so a big size never invents detail
  // — it just stops throwing the original's detail away.)
  const sharpPhotoSrc = getSharpPhotoUrl(photoSrc);
  const sharpLeagueLogo = leagueLogoUrl
    ? convertGoogleDriveUrl(leagueLogoUrl)
    : null;

  return (
    <div
      data-testid="player-card"
      className={cn(
        'relative aspect-video w-full overflow-hidden rounded-2xl bg-[#040b26] text-white ring-1 ring-cyan-400/30',
        className
      )}
      style={{
        background:
          'linear-gradient(115deg, #040b26 0%, #071638 55%, #0a1e4e 100%)',
      }}
    >
      {/* Diagonal accent glow, as in the template */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-24 -top-32 h-96 w-96 rotate-45 bg-blue-600/25 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -right-16 h-96 w-96 rotate-45 bg-cyan-500/15 blur-3xl"
      />

      <div
        className="relative flex h-full"
        style={{ fontSize: `clamp(9px, 1.35vw, ${baseFontMax}px)` }}
      >
        {showPhoto && (
          <div className="relative flex h-full w-[30%] shrink-0 flex-col items-center justify-center gap-[0.6em] px-[1.2%]">
            {serialOnPhoto && (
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
        )}

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.45em] px-[4%] py-[3%]">
          {showHeaderRow && !hideHeader && (
            <div className="flex items-center justify-between gap-2">
              {cfg.showHeader ? (
                <span className="flex items-center gap-2 text-[1.25em] font-black tracking-tight text-white">
                  <img
                    src="/images/sports/logo-final.png"
                    alt=""
                    className="h-[1.6em] w-[1.6em] shrink-0 object-contain"
                  />
                  PowerAuction
                </span>
              ) : (
                <span />
              )}
              {cfg.showLeagueBadge && leagueName && (
                <span className="flex min-w-0 items-center gap-1.5 text-[0.95em] font-bold uppercase tracking-wider text-white/90">
                  {sharpLeagueLogo ? (
                    <img
                      src={sharpLeagueLogo}
                      alt=""
                      className="h-[1.6em] w-[1.6em] shrink-0 rounded object-cover"
                    />
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      className="h-[1.5em] w-[1.5em] shrink-0 text-cyan-300"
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
                  )}
                  <span className="truncate">{leagueName}</span>
                </span>
              )}
            </div>
          )}

          {((cfg.showSerial && serial != null && !serialOnPhoto) || (cfg.showCategory && category)) ? (
            <div className="flex flex-wrap items-center gap-2">
              {cfg.showSerial && serial != null && !serialOnPhoto && (
                <span className="rounded-lg border-2 border-cyan-400 px-2 py-0.5 text-[1.5em] font-black leading-none text-cyan-300">
                  {serial}
                </span>
              )}
              {cfg.showCategory && category && (
                <span className="rounded-lg border border-white/60 bg-white/5 px-2.5 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white">
                  {category}
                </span>
              )}
            </div>
          ) : null}

          {cfg.showName && player?.name && (
            <h2 className="truncate text-[2.6em] font-black uppercase leading-none tracking-tight">
              {player.name}
            </h2>
          )}

          {specialty && (
            <p className="truncate text-[1.05em] font-semibold text-cyan-200/90">
              {specialty}
            </p>
          )}

          {cfg.showRole && role && (
            <div>
              <span className="inline-block rounded-full border border-sky-300/70 px-3 py-1 text-[1.05em] font-bold uppercase leading-none tracking-wider text-white">
                {role}
              </span>
            </div>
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

          {showPrices && (
            <div className="flex items-stretch gap-[4%]">
              {cfg.showBasePrice && basePrice != null && (
                <div className="min-w-0">
                  <p className="text-[0.85em] font-bold uppercase tracking-wider text-white/85">
                    Base price
                  </p>
                  <p className="truncate text-[1.7em] font-black tabular-nums leading-tight">
                    {basePrice}
                  </p>
                </div>
              )}
              {cfg.showCurrentBid && bid != null && (
                <div
                  className={cn(
                    'min-w-0 flex-1 rounded-md bg-blue-600 px-3 py-1',
                    bidPulse && 'ring-2 ring-amber-300'
                  )}
                >
                  <p className="text-[0.85em] font-bold uppercase tracking-wider text-white/90">
                    Current bid
                  </p>
                  <p className="truncate text-[1.7em] font-black tabular-nums leading-tight text-white">
                    {bid}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
