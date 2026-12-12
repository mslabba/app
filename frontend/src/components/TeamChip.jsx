import React, { memo } from 'react';
import { cn } from '@/lib/utils';

const money = (n) => `₹${Number(n ?? 0).toLocaleString()}`;

/**
 * Compact team chip — tap to place the next operator bid (issue #94).
 *
 * Shows the team's remaining purse and, next to it, the safe bid for
 * the player currently on the block (``safeBid``; null renders an
 * em-dash, never a guessed number). When ``categoryLimit`` says the
 * team is already at the maximum for the on-block player's category,
 * a "category full" marker shows — a warning only, the tile still
 * works.
 */
const TeamChip = memo(function TeamChip({
  team,
  selected,
  disabled,
  onSelect,
  safeBid = null,
  categoryLimit = null,
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(team.id)}
      className={cn(
        'flex min-w-0 flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center transition',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400',
        selected
          ? 'border-red-400/60 bg-red-600/20 ring-1 ring-red-400/30'
          : 'border-white/10 bg-white/5 hover:border-white/25 hover:bg-white/10',
        disabled && 'cursor-not-allowed opacity-40'
      )}
    >
      {team.logo_url ? (
        <img
          src={team.logo_url}
          alt=""
          className="h-8 w-8 rounded-full object-cover ring-1 ring-white/20"
          loading="lazy"
        />
      ) : (
        <div
          className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
          style={{ backgroundColor: team.color || '#e11d2e' }}
        >
          {(team.name || '?').charAt(0)}
        </div>
      )}
      <span className="w-full truncate text-[11px] font-medium text-white/90">{team.name}</span>
      <span className="text-[10px] text-emerald-300/90">{money(team.remaining)}</span>
      <span className="text-[10px] text-white/55">
        Safe bid {safeBid == null ? '—' : money(safeBid)}
      </span>
      {categoryLimit?.at_max && (
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
          {categoryLimit.category_name} full
        </span>
      )}
    </button>
  );
});

export default TeamChip;
