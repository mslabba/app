/**
 * Shared presentational pieces for the tournament conduction screens
 * (fixtures board, match day, match detail, public page). Pure —
 * data comes in as props so the states can be unit-tested directly.
 */
import { Link } from 'react-router-dom';
import {
  checklistProgress,
  formatDateTime,
  formatPointsRow,
  normalizeTopPerformers,
  officialsSummary,
  recipientsLabel,
  resultSummary,
  statusLabel,
} from '@/lib/tournament';

const STATUS_CLASSES = {
  scheduled: 'border-sky-400/40 bg-sky-500/10 text-sky-200',
  toss: 'border-amber-400/40 bg-amber-500/10 text-amber-200',
  live: 'border-red-400/50 bg-red-600 text-white',
  completed: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200',
  abandoned: 'border-white/20 bg-white/10 text-white/60',
};

export function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
        STATUS_CLASSES[status] || STATUS_CLASSES.scheduled
      }`}
    >
      {status === 'live' ? '● ' : ''}
      {statusLabel(status)}
    </span>
  );
}

export function ChecklistProgress({ match, checklist, showLabel = true }) {
  const progress = checklistProgress(checklist || match);
  if (!progress.total) return null;
  return (
    <div>
      {showLabel && (
        <div className="flex items-center justify-between text-xs text-white/60">
          <span>
            Checklist {progress.label}
            {progress.complete ? ' ✓' : ''}
          </span>
          <span>{progress.percent}%</span>
        </div>
      )}
      <div
        className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuenow={progress.done}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-label={`Checklist ${progress.label} done`}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400"
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  );
}

export function MatchCard({
  match,
  to,
  highlight = false,
  showOfficials = false,
  showChecklist = true,
}) {
  const summary = resultSummary(match);
  const body = (
    <div
      className={`rounded-2xl border p-4 ${
        highlight
          ? 'border-red-400/60 bg-red-500/10'
          : match.status === 'live'
            ? 'border-red-400/50 bg-white/5'
            : 'border-white/10 bg-white/5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-white/55">
          Match {match.match_number}
          {match.group ? ` · ${match.group}` : ''}
          {match.stage === 'final' ? ' · Final' : ''}
          {match.start_time ? ` · ${match.start_time}` : ''}
          {match.venue ? ` · ${match.venue}` : ''}
        </span>
        <StatusBadge status={match.status} />
      </div>
      <p className="mt-2 text-base font-bold text-white">
        {match.team_a} <span className="font-normal text-white/40">vs</span> {match.team_b}
      </p>
      {highlight && <p className="mt-1 text-xs font-bold uppercase tracking-wide text-red-300">Next match</p>}
      {summary && <p className="mt-1 text-sm text-white/70">{summary}</p>}
      {showOfficials && officialsSummary(match) && (
        <p className="mt-1 text-xs text-white/50">{officialsSummary(match)}</p>
      )}
      {showChecklist && (
        <div className="mt-3">
          <ChecklistProgress match={match} />
        </div>
      )}
    </div>
  );
  if (!to) return body;
  return (
    <Link to={to} className="block transition hover:brightness-125">
      {body}
    </Link>
  );
}

export function PointsTable({ group }) {
  const rows = group?.rows || [];
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/5 p-4">
      <h3 className="mb-3 text-lg font-bold text-white">
        Points table{group?.group ? ` · ${group.group}` : ''}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-white/55">No results yet — the table fills in as matches complete.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-white/45">
              <th className="py-2 pr-2">#</th>
              <th className="py-2 pr-2">Team</th>
              <th className="py-2 pr-2 text-right">P</th>
              <th className="py-2 pr-2 text-right">W</th>
              <th className="py-2 pr-2 text-right">L</th>
              <th className="py-2 pr-2 text-right">T</th>
              <th className="py-2 pr-2 text-right">NR</th>
              <th className="py-2 pr-2 text-right">Pts</th>
              <th className="py-2 text-right">NRR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const cells = formatPointsRow(row, i + 1);
              return (
                <tr key={`${cells.team}-${i}`} className="border-t border-white/10 text-white/85">
                  <td className="py-2 pr-2 text-white/45">{cells.position}</td>
                  <td className="py-2 pr-2 font-semibold text-white">{cells.team}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{cells.played}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{cells.won}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{cells.lost}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{cells.tied}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{cells.noResult}</td>
                  <td className="py-2 pr-2 text-right font-bold tabular-nums text-white">{cells.points}</td>
                  <td className="py-2 text-right tabular-nums">{cells.nrr}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function PointsTables({ groups }) {
  if (!groups?.length) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h3 className="text-lg font-bold text-white">Points table</h3>
        <p className="mt-2 text-sm text-white/55">No results yet — the table fills in as matches complete.</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {groups.map((group) => (
        <PointsTable key={group.group || 'table'} group={group} />
      ))}
    </div>
  );
}

/**
 * Prepared notification messages. Sending is gated off — this log is
 * display only and is labelled as such everywhere it appears.
 */
export function NotificationLog({ notifications }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-bold text-white">Notification log</h3>
        <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-200">
          Prepared — not sent
        </span>
      </div>
      <p className="mt-1 text-xs text-white/55">
        These messages are prepared only. Sending is gated off — nobody has been notified.
      </p>
      {!notifications?.length ? (
        <p className="mt-3 text-sm text-white/55">No prepared messages yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/10">
          {notifications.map((n) => (
            <li key={n.id} className="py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-white">
                  {n.kind}
                  {n.match_number ? ` · Match ${n.match_number}` : ''}
                </p>
                <span className="text-xs text-white/45">
                  {n.status === 'gated' ? 'Not sent (gated)' : n.status}
                  {n.created_at ? ` · ${formatDateTime(n.created_at)}` : ''}
                </span>
              </div>
              {recipientsLabel(n.recipients) && (
                <p className="mt-0.5 text-xs text-white/50">To: {recipientsLabel(n.recipients)}</p>
              )}
              <p className="mt-1 text-sm text-white/75">{n.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PerformerList({ title, entries, unit }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <h3 className="mb-2 text-base font-bold text-white">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-white/55">Nothing yet.</p>
      ) : (
        <ol className="space-y-1.5">
          {entries.map((entry, i) => (
            <li key={`${entry.name}-${i}`} className="flex items-baseline gap-2 text-sm text-white/85">
              <span className="w-5 text-white/40">{i + 1}</span>
              <span className="flex-1">
                {entry.name}
                {entry.team ? <span className="text-white/50"> · {entry.team}</span> : null}
              </span>
              {entry.value !== '' && entry.value !== undefined && (
                <span className="font-bold tabular-nums text-white">
                  {entry.value}
                  {unit ? <span className="ml-1 text-xs font-normal text-white/50">{unit}</span> : null}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function TopPerformers({ topPerformers }) {
  const { batters, bowlers, manOfMatch } = normalizeTopPerformers(topPerformers);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <PerformerList title="Top batters" entries={batters} unit="runs" />
      <PerformerList title="Top bowlers" entries={bowlers} unit="wkts" />
      <PerformerList title="Man of the match" entries={manOfMatch} unit="" />
    </div>
  );
}
