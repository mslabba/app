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
    row: 'border-amber-300/70 shadow-[0_10px_36px_-12px_rgba(245,158,11,0.65)]',
    rowBackground:
      'linear-gradient(100deg, rgba(251,191,36,0.34), rgba(249,115,22,0.20) 55%, rgba(225,29,46,0.14))',
    rank: 'text-amber-950 ring-2 ring-white/80',
    rankBackground: 'linear-gradient(140deg, #fde68a, #f59e0b 60%, #d97706)',
    price: 'text-amber-300',
    label: 'Gold',
  },
  2: {
    row: 'border-slate-200/60 shadow-[0_10px_36px_-14px_rgba(148,163,184,0.7)]',
    rowBackground:
      'linear-gradient(100deg, rgba(226,232,240,0.30), rgba(148,163,184,0.18) 55%, rgba(56,189,248,0.14))',
    rank: 'text-slate-950 ring-2 ring-white/80',
    rankBackground: 'linear-gradient(140deg, #f8fafc, #cbd5e1 60%, #94a3b8)',
    price: 'text-slate-100',
    label: 'Silver',
  },
  3: {
    row: 'border-orange-300/60 shadow-[0_10px_36px_-12px_rgba(249,115,22,0.6)]',
    rowBackground:
      'linear-gradient(100deg, rgba(251,146,60,0.32), rgba(234,88,12,0.20) 55%, rgba(190,24,93,0.14))',
    rank: 'text-white ring-2 ring-white/70',
    rankBackground: 'linear-gradient(140deg, #fdba74, #ea580c 60%, #9a3412)',
    price: 'text-orange-300',
    label: 'Bronze',
  },
};

// Vivid accents cycled through ranks 4+ (badges + prices), matching the PDF.
const rankColors = ['#7c3aed', '#0284c7', '#059669', '#db2777', '#ea580c', '#2563eb', '#0d9488'];
const accentFor = (entry) =>
  medalStyles[entry.rank]
    ? null
    : rankColors[(entry.rank - 4) % rankColors.length];

function PlayerPhoto({ entry, hero = false }) {
  const [failed, setFailed] = useState(false);
  const photoUrl = entry.photoUrl ? convertGoogleDriveUrl(entry.photoUrl) : null;

  if (!photoUrl || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'flex shrink-0 items-center justify-center rounded-xl border-2 border-white/40 font-bold text-white shadow-lg',
          hero ? 'h-16 w-16 text-lg sm:h-20 sm:w-20' : 'h-14 w-14 text-base sm:h-16 sm:w-16'
        )}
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
      className={cn(
        'shrink-0 rounded-xl border-2 border-white/40 bg-white/10 object-cover shadow-lg',
        hero ? 'h-16 w-16 sm:h-20 sm:w-20' : 'h-14 w-14 sm:h-16 sm:w-16'
      )}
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
    <Card
      id="highest-sold-players"
      className="glass mb-8 scroll-mt-24 overflow-hidden border-fuchsia-300/30 shadow-[0_24px_70px_-24px_rgba(168,24,110,0.55)]"
      style={{
        background:
          'linear-gradient(135deg, rgba(17,24,82,0.92), rgba(76,29,149,0.88) 38%, rgba(168,24,110,0.82) 72%, rgba(225,29,46,0.80))',
      }}
    >
      <CardHeader className="gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-white">
              <Crown className="h-6 w-6 text-amber-300 drop-shadow" aria-hidden="true" />
              Highest Sold Players
            </CardTitle>
            <p className="mt-1 text-sm font-medium text-amber-100/85">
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
                      'bg-gradient-to-r from-fuchsia-600 via-rose-600 to-orange-500 text-white shadow-lg hover:text-white'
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
              className="bg-gradient-to-r from-amber-300 to-orange-400 font-bold text-amber-950 shadow-lg hover:from-amber-200 hover:to-orange-300"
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
              const accent = accentFor(entry);
              const meta = [entry.categoryName, entry.role].filter(Boolean).join(' · ');
              return (
                <li
                  key={entry.id || `${entry.position}-${entry.name}`}
                  className={cn(
                    'grid grid-cols-[2.75rem_3.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.08] p-3 shadow-lg backdrop-blur transition hover:bg-white/[0.13] sm:grid-cols-[3.25rem_4rem_minmax(0,1fr)_auto] sm:gap-4 md:grid-cols-[3.25rem_4rem_minmax(0,1fr)_minmax(11rem,0.75fr)_auto]',
                    medal && 'p-3.5 sm:p-4',
                    medal?.row
                  )}
                  style={{
                    borderLeft: `5px solid ${entry.teamColor || accent || '#e11d2e'}`,
                    ...(medal ? { background: medal.rowBackground } : {}),
                  }}
                >
                  <div className="flex flex-col items-center gap-1">
                    <span
                      aria-label={`Rank ${entry.rank}${medal ? `, ${medal.label}` : ''}`}
                      className={cn(
                        'flex items-center justify-center rounded-full font-extrabold shadow-lg ring-2 ring-white/50',
                        medal ? 'h-12 w-12 text-lg' : 'h-10 w-10 text-base text-white',
                        medal?.rank
                      )}
                      style={{
                        background: medal ? medal.rankBackground : accent,
                      }}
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
                    hero={Boolean(medal)}
                  />

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        className={cn(
                          'truncate font-extrabold text-white',
                          medal ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
                        )}
                      >
                        {entry.name}
                      </h3>
                      {entry.categoryName && (
                        <Badge
                          variant="secondary"
                          className="border border-white/30 text-[11px] font-bold text-white"
                          style={{ backgroundColor: accent || 'rgba(217,164,32,0.85)' }}
                        >
                          {entry.categoryName}
                        </Badge>
                      )}
                    </div>
                    {meta && <p className="mt-0.5 truncate text-sm font-medium text-white/70">{meta}</p>}
                    <TeamName entry={entry} className="mt-1.5 flex md:hidden" />
                  </div>

                  <TeamName entry={entry} className="hidden md:flex" />

                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-white/45">
                      Final price
                    </p>
                    <p
                      className={cn(
                        'whitespace-nowrap font-extrabold drop-shadow',
                        medal ? 'text-2xl sm:text-3xl' : 'text-lg sm:text-xl',
                        medal?.price || 'text-white'
                      )}
                      style={accent ? { color: '#fff', textShadow: `0 2px 14px ${accent}` } : undefined}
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
