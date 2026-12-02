import { cn } from '@/lib/utils';
import { getBoardTheme } from '@/lib/boardThemes';

/**
 * Fixed full-viewport broadcast chrome for OBS/vMix.
 * No page scroll — everything fits in 100vh.
 */
export default function BroadcastShell({
  children,
  className,
  event,
  sponsors,
  footerLeft,
  footerRight,
  theme: themeProp,
}) {
  const theme = getBoardTheme(themeProp?.id || themeProp);
  const list = (sponsors || []).filter((s) => s && (s.logo_url || s.name));
  // Repeat so the ticker track is always wider than the screen, then duplicate for a seamless loop
  const reps = list.length ? Math.max(1, Math.ceil(8 / list.length)) : 0;
  const base = Array.from({ length: reps }, () => list).flat();
  const tickerSeconds = Math.max(20, base.length * 4);

  return (
    <div
      className={cn(
        'fixed inset-0 flex h-[100dvh] w-full flex-col overflow-hidden text-white',
        'bg-[#0a0809]',
        className
      )}
      style={{
        background: theme.shellBackground,
      }}
    >
      {/* Page header: event logo + name top-left, PowerAuction logo +
          "Powered by PowerAuction" top-right — the arrangement in the
          board mockups. The card below hides its own header so the
          logos sit at the top of the page, not in the middle of it. */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-cyan-400/70 px-4 py-2 sm:px-6 sm:py-2.5">
        {event?.name ? (
          <span className="flex min-w-0 items-center gap-2.5 text-base font-black uppercase tracking-wide sm:text-xl">
            {event?.logo_url && (
              <img
                src={event.logo_url}
                alt=""
                className="h-9 w-9 shrink-0 rounded-lg object-contain ring-1 ring-white/20 sm:h-11 sm:w-11"
              />
            )}
            <span className="truncate">{String(event.name).toUpperCase()}</span>
          </span>
        ) : (
          <span />
        )}
        <span className="flex shrink-0 items-center gap-2 text-sm font-bold sm:text-base">
          <img
            src="/images/sports/logo-final.png"
            alt=""
            className="h-9 w-9 shrink-0 object-contain sm:h-11 sm:w-11"
          />
          Powered by PowerAuction
        </span>
      </header>

      {list.length > 0 && (
        <div className="sponsor-ticker relative z-10 shrink-0 overflow-hidden border-b border-white/10 bg-black/30 py-1.5 sm:py-2">
          <div
            className="sponsor-ticker-track flex w-max items-center"
            style={{ animationDuration: `${tickerSeconds}s` }}
          >
            {[0, 1].map((copy) =>
              base.map((s, i) => (
                <div
                  key={`${copy}-${i}-${s.id || s.name}`}
                  aria-hidden={copy === 1 ? true : undefined}
                  className="mr-3 flex h-10 shrink-0 items-center gap-2 rounded-lg bg-white/95 sm:mr-4 px-3 shadow-md ring-1 ring-white/30 sm:h-12"
                  title={s.name || 'Sponsor'}
                >
                  {s.logo_url && (
                    <img
                      src={s.logo_url}
                      alt={s.name || 'Sponsor'}
                      className="h-7 max-w-[7rem] object-contain sm:h-9 sm:max-w-[9rem]"
                    />
                  )}
                  {(!s.logo_url || s.name) && (
                    <span className="whitespace-nowrap text-xs font-bold uppercase tracking-wide text-gray-800 sm:text-sm">
                      {s.name}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main: fills remaining height, no page scroll */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2 sm:px-6 sm:py-3 lg:px-8">
        {children}
      </main>

      {/* Compact footer; overflow sponsors can sit here if many */}
      <footer className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-t border-white/10 px-4 py-1.5 text-[10px] text-white/40 sm:px-6">
        <span className="truncate">{footerLeft || 'PowerAuction'}</span>
        <span className="shrink-0">{footerRight}</span>
      </footer>
    </div>
  );
}
