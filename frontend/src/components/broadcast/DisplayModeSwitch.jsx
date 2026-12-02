// Display-board mode switch for the operator console (AuctionControl).
//
// Segmented Player / Team Stats control. Presentational only — the
// caller owns the current mode and the POST (see lib/displayMode).
// Plain <button>s and no `@/` imports, so it stays unit-testable under
// Jest (which does not map the `@/` alias).
export default function DisplayModeSwitch({ mode = 'player', busy = false, onChange }) {
  const options = [
    { id: 'player', label: 'Player' },
    { id: 'teams', label: 'Team Stats' },
  ];
  return (
    <div
      className="flex items-center rounded-md border border-white/20 bg-white/5 p-0.5"
      role="group"
      aria-label="Display board view"
    >
      {options.map((opt) => {
        const active = mode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={busy}
            aria-pressed={active}
            onClick={() => onChange?.(opt.id)}
            className={
              active
                ? 'rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-400'
                : 'rounded px-3 py-1.5 text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white'
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
