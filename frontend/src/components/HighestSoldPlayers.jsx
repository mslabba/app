import { useMemo, useState } from 'react';
import { Crown, Download, Medal, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  HIGHEST_SOLD_LIMITS,
  countHighestSoldPlayers,
  rankHighestSoldPlayers,
} from '@/lib/highestSoldPlayers';
import { convertGoogleDriveUrl } from '@/utils/imageUtils';
import { generateHighestSoldPlayersPDF } from '@/utils/pdfGenerator';
import { cn } from '@/lib/utils';

const formatMoney = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

const initialsOf = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

const medalStyles = {
  1: {
    row: 'border-amber-300/50 bg-amber-400/10',
    rank: 'bg-amber-400 text-amber-950 shadow-amber-950/30',
    label: 'Gold',
  },
  2: {
    row: 'border-slate-300/40 bg-slate-300/10',
    rank: 'bg-slate-300 text-slate-950 shadow-slate-950/30',
    label: 'Silver',
  },
  3: {
    row: 'border-orange-400/40 bg-orange-500/10',
    rank: 'bg-orange-500 text-white shadow-orange-950/30',
    label: 'Bronze',
  },
};

function PlayerPhoto({ entry }) {
  const [failed, setFailed] = useState(false);
  const photoUrl = entry.photoUrl ? convertGoogleDriveUrl(entry.photoUrl) : null;

  if (!photoUrl || failed) {
    return (
      <div
        aria-hidden="true"
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/20 text-base font-bold text-white shadow-lg sm:h-16 sm:w-16"
        style={{ backgroundColor: entry.teamColor || '#e11d2e' }}
      >
        {initialsOf(entry.name)}
      </div>
    );
  }

  return (
    <img
      src={photoUrl}
      alt={`${entry.name} photo`}
      className="h-14 w-14 shrink-0 rounded-xl border border-white/25 bg-white/10 object-cover shadow-lg sm:h-16 sm:w-16"
      onError={() => setFailed(true)}
    />
  );
}

function TeamMark({ entry }) {
  const [failed, setFailed] = useState(false);
  const logoUrl = entry.teamLogoUrl
    ? convertGoogleDriveUrl(entry.teamLogoUrl)
    : null;

  if (!logoUrl || failed) {
    return (
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
        style={{ backgroundColor: entry.teamColor || '#e11d2e' }}
      />
    );
  }

  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white p-1 shadow">
      <img
        src={logoUrl}
        alt=""
        className="max-h-full max-w-full object-contain"
        onError={() => setFailed(true)}
      />
    </span>
  );
}

function TeamName({ entry, className }) {
  return (
    <div className={cn('min-w-0 items-center gap-2', className)}>
      <TeamMark entry={entry} />
      <span className="truncate font-semibold text-white/90">{entry.teamName}</span>
    </div>
  );
}

export default function HighestSoldPlayers({
  players = [],
  teams = [],
  categories = [],
  event = null,
}) {
  const [limit, setLimit] = useState('10');
  const [exporting, setExporting] = useState(false);

  const totalSold = useMemo(() => countHighestSoldPlayers(players), [players]);
  const entries = useMemo(
    () => rankHighestSoldPlayers(players, teams, categories, limit),
    [players, teams, categories, limit]
  );

  const handleExport = async () => {
    if (!entries.length || exporting) return;
    setExporting(true);
    try {
      await generateHighestSoldPlayersPDF(players, teams, categories, event, limit);
      toast.success('Highest Sold Players PDF downloaded');
    } catch (error) {
      console.error('Failed to generate Highest Sold Players PDF:', error);
      toast.error('Failed to generate Highest Sold Players PDF');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card id="highest-sold-players" className="glass mb-8 scroll-mt-24 border-white/20">
      <CardHeader className="gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-white">
              <Crown className="h-5 w-5 text-amber-300" aria-hidden="true" />
              Highest Sold Players
            </CardTitle>
            <p className="mt-1 text-sm text-white/60">
              Ranked by final sold price
              {totalSold > 0 && ` · Showing ${entries.length} of ${totalSold} sold`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex rounded-lg border border-white/15 bg-black/25 p-1"
              role="group"
              aria-label="Number of highest sold players to show"
            >
              {HIGHEST_SOLD_LIMITS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={limit === option.value}
                  onClick={() => setLimit(option.value)}
                  className={cn(
                    'h-8 px-3 text-white/70 hover:bg-white/10 hover:text-white',
                    limit === option.value &&
                      'bg-red-600 text-white shadow hover:bg-red-600 hover:text-white'
                  )}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              onClick={handleExport}
              disabled={!entries.length || exporting}
              className="bg-white text-slate-950 hover:bg-white/90"
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              {exporting ? 'Preparing PDF…' : 'Export PDF'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {entries.length === 0 ? (
          <div className="py-10 text-center">
            <Trophy className="mx-auto mb-4 h-14 w-14 text-white/35" aria-hidden="true" />
            <p className="font-medium text-white/70">No players sold yet</p>
            <p className="mt-1 text-sm text-white/45">
              The highest sold players will appear here once sales are recorded.
            </p>
          </div>
        ) : (
          <ol className="space-y-2.5" aria-label="Highest sold players ranking">
            {entries.map((entry) => {
              const medal = medalStyles[entry.rank];
              const meta = [entry.categoryName, entry.role].filter(Boolean).join(' · ');
              return (
                <li
                  key={entry.id || `${entry.position}-${entry.name}`}
                  className={cn(
                    'grid grid-cols-[2.75rem_3.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] p-3 transition hover:bg-white/[0.09] sm:grid-cols-[3.25rem_4rem_minmax(0,1fr)_auto] sm:gap-4 md:grid-cols-[3.25rem_4rem_minmax(0,1fr)_minmax(11rem,0.75fr)_auto]',
                    medal?.row
                  )}
                >
                  <div className="flex flex-col items-center gap-1">
                    <span
                      aria-label={`Rank ${entry.rank}${medal ? `, ${medal.label}` : ''}`}
                      className={cn(
                        'flex h-10 w-10 items-center justify-center rounded-full text-base font-extrabold shadow-lg',
                        medal?.rank || 'bg-white/10 text-white/75'
                      )}
                    >
                      {entry.rank}
                    </span>
                    {medal && (
                      <span className="flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide text-white/60">
                        <Medal className="h-3 w-3" aria-hidden="true" />
                        {medal.label}
                      </span>
                    )}
                  </div>

                  <PlayerPhoto
                    key={`${entry.id || entry.name}-${entry.photoUrl || 'initials'}`}
                    entry={entry}
                  />

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-bold text-white sm:text-lg">
                        {entry.name}
                      </h3>
                      {entry.categoryName && (
                        <Badge
                          variant="secondary"
                          className="border border-white/15 bg-white/10 text-[11px] text-white/80"
                        >
                          {entry.categoryName}
                        </Badge>
                      )}
                    </div>
                    {meta && <p className="mt-0.5 truncate text-sm text-white/55">{meta}</p>}
                    <TeamName entry={entry} className="mt-1.5 flex md:hidden" />
                  </div>

                  <TeamName entry={entry} className="hidden md:flex" />

                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-white/45">
                      Final price
                    </p>
                    <p
                      className={cn(
                        'whitespace-nowrap text-lg font-extrabold sm:text-xl',
                        entry.rank === 1 ? 'text-amber-300' : 'text-white'
                      )}
                    >
                      {formatMoney(entry.finalPrice)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
