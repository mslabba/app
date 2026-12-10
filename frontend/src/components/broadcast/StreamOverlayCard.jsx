import { getSharpPhotoUrl } from '@/utils/imageUtils';

/**
 * Stream overlay card — the bottom band for the YouTube/OBS overlay
 * (/overlay/:eventId). Pure presentational: it fetches nothing, so it
 * can be unit-tested with renderToStaticMarkup like BoardPlayerView.
 *
 * Geometry is fixed for a 1920x1080 canvas: the band sits inside the
 * title-safe area (96px left/right, 54px bottom) and occupies roughly
 * the bottom 14% of the frame. The player photo is taller than the
 * band (220px vs 150px) and pops out above it, its bottom edge flush
 * with the band's bottom edge. Left: serial + role/category pills,
 * player name, opening price. Right: current bid (large) + leading
 * team, or AWAITING FIRST BID before any bid, or the SOLD / UNSOLD
 * flash when `result` is a fresh last_result. Renders null when there
 * is no player and no result — the OBS browser source then composites
 * nothing at all.
 *
 * Only transform / opacity are animated (GPU-composited), so the band
 * stays sharp after YouTube re-encodes it.
 */
const formatInr = (amount) => {
  if (amount == null || Number.isNaN(Number(amount))) return null;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount));
};

const BAND_STYLE = {
  position: 'absolute',
  left: 96,
  right: 96,
  bottom: 54,
  height: 150,
  display: 'flex',
  alignItems: 'flex-end',
  gap: 32,
  padding: '16px 40px',
  borderRadius: 16,
  background: 'linear-gradient(90deg, rgba(8,6,9,0.94) 0%, rgba(26,12,18,0.94) 100%)',
  borderTop: '4px solid #d4a017',
  boxShadow: '0 12px 48px rgba(0,0,0,0.55)',
  animation: 'stream-overlay-in 350ms ease-out both',
  fontFamily: "'Inter', -apple-system, 'Segoe UI', sans-serif",
  color: '#ffffff',
};

const PHOTO_STYLE = {
  width: 176,
  height: 220,
  flexShrink: 0,
  alignSelf: 'flex-end',
  marginBottom: -16,
  objectFit: 'cover',
  borderRadius: 12,
  border: '3px solid #d4a017',
  boxShadow: '0 0 32px rgba(212,160,23,0.45)',
  background: '#1c1518',
};

const StreamOverlayCard = ({
  player = null,
  serial = null,
  categoryName = null,
  currentBid = null,
  basePrice = null,
  hasBids = false,
  leadingTeam = null,
  result = null,
}) => {
  if (!player && !result) return null;

  const isSold = result?.type === 'sold';
  const name = player?.name || result?.playerName || '';
  const photoSrc = getSharpPhotoUrl(player?.photo_url || result?.photoUrl);
  const openingPrice = formatInr(basePrice ?? player?.base_price ?? player?.current_price);
  const bidPrice = formatInr(currentBid);
  const resultPrice = formatInr(result?.price);

  return (
    <>
      <style>{`@keyframes stream-overlay-in { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }`}</style>
      <div className="stream-overlay-band" style={BAND_STYLE}>
        {/* Left: identity */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {serial && (
              <span
                style={{
                  padding: '3px 12px',
                  borderRadius: 999,
                  border: '2px solid #d4a017',
                  fontSize: 16,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  color: '#f5c542',
                }}
              >
                #{serial}
              </span>
            )}
            {player?.position && (
              <span
                style={{
                  padding: '3px 12px',
                  borderRadius: 999,
                  background: '#b01020',
                  fontSize: 16,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                {player.position}
              </span>
            )}
            {categoryName && categoryName !== '—' && (
              <span
                style={{
                  padding: '3px 12px',
                  borderRadius: 999,
                  border: '2px solid rgba(255,255,255,0.45)',
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'rgba(255,255,255,0.85)',
                }}
              >
                {categoryName}
              </span>
            )}
          </div>
          <div
            style={{
              fontSize: 44,
              lineHeight: 1.05,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '-0.01em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {name}
          </div>
          {openingPrice && (
            <div
              style={{
                fontSize: 17,
                fontWeight: 700,
                letterSpacing: '0.12em',
                color: 'rgba(255,255,255,0.65)',
                textTransform: 'uppercase',
              }}
            >
              Opening price {openingPrice}
            </div>
          )}
        </div>

        {/* Centre: photo */}
        {photoSrc ? (
          <img src={photoSrc} alt={name} style={PHOTO_STYLE} />
        ) : (
          <div
            style={{
              ...PHOTO_STYLE,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 64,
              fontWeight: 800,
              color: '#f5c542',
            }}
          >
            {name
              .split(' ')
              .map((w) => w[0])
              .filter(Boolean)
              .slice(0, 2)
              .join('')}
          </div>
        )}

        {/* Right: bid / result flash */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'flex-end',
            textAlign: 'right',
            gap: 6,
          }}
        >
          {result ? (
            <>
              <div
                style={{
                  fontSize: 52,
                  lineHeight: 1,
                  fontWeight: 800,
                  letterSpacing: '0.02em',
                  color: isSold ? '#22c55e' : '#ef4444',
                }}
              >
                {isSold ? 'SOLD' : 'UNSOLD'}
              </div>
              {isSold && resultPrice && (
                <div style={{ fontSize: 30, fontWeight: 800, color: '#f5c542' }}>
                  {resultPrice}
                </div>
              )}
              {isSold && result?.teamName && (
                <div
                  style={{
                    fontSize: 20,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'rgba(255,255,255,0.85)',
                  }}
                >
                  to {result.teamName}
                </div>
              )}
            </>
          ) : hasBids && bidPrice ? (
            <>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  color: 'rgba(255,255,255,0.65)',
                  textTransform: 'uppercase',
                }}
              >
                Current bid
              </div>
              <div style={{ fontSize: 52, lineHeight: 1, fontWeight: 800, color: '#f5c542' }}>
                {bidPrice}
              </div>
              {leadingTeam?.name && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    fontSize: 20,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  {leadingTeam.logoUrl && (
                    <img
                      src={leadingTeam.logoUrl}
                      alt=""
                      style={{ width: 32, height: 32, objectFit: 'contain' }}
                    />
                  )}
                  <span>{leadingTeam.name}</span>
                </div>
              )}
            </>
          ) : (
            <>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  color: 'rgba(255,255,255,0.65)',
                  textTransform: 'uppercase',
                }}
              >
                Opening price
              </div>
              {openingPrice && (
                <div style={{ fontSize: 52, lineHeight: 1, fontWeight: 800, color: '#f5c542' }}>
                  {openingPrice}
                </div>
              )}
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: 'rgba(255,255,255,0.85)',
                }}
              >
                Awaiting first bid
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default StreamOverlayCard;
