// Board top bar for the full-screen display board (display-board redesign).
//
// Common to every board view: the event logo + event name top-LEFT and
// the PowerAuction logo + "Powered by PowerAuction" top-RIGHT, with a
// thin cyan divider line below the bar. This is the arrangement in the
// board mockups — it replaces the PlayerCard header arrangement
// (PowerAuction top-left, event top-right) for the full-screen board.
//
// Props: `event` — `{ name, logo_url }` or null. When there is no event
// logo, just the event name shows; when there is no event at all, just
// the PowerAuction side shows.
import { convertGoogleDriveUrl } from '../../utils/imageUtils';

export default function BoardTopBar({ event }) {
  const eventName = event?.name ? String(event.name).toUpperCase() : null;
  const eventLogo = event?.logo_url ? convertGoogleDriveUrl(event.logo_url) : null;

  return (
    <header
      data-testid="board-top-bar"
      className="flex w-full shrink-0 items-center justify-between gap-4 border-b border-cyan-400/70 bg-[#040b26] px-[3%] py-[1.2%] text-white"
    >
      {eventName ? (
        <span className="flex min-w-0 items-center gap-3 text-[clamp(18px,1.8vw,32px)] font-black uppercase leading-none tracking-wide">
          {eventLogo ? (
            <img
              src={eventLogo}
              alt=""
              className="h-[1.6em] w-[1.6em] shrink-0 rounded object-contain"
            />
          ) : null}
          <span className="truncate">{eventName}</span>
        </span>
      ) : (
        <span />
      )}
      <span className="flex shrink-0 items-center gap-2 text-[clamp(16px,1.5vw,28px)] font-bold leading-none text-white">
        <img
          src="/images/sports/logo-final.png"
          alt=""
          className="h-[1.6em] w-[1.6em] shrink-0 object-contain"
        />
        Powered by PowerAuction
      </span>
    </header>
  );
}
