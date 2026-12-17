/**
 * Public tournament page — no login, no AppShell. The link the
 * organiser shares: live/next match, fixtures and results by day,
 * points tables and top performers. Mobile-first.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Trophy } from 'lucide-react';
import { groupMatchesByDay, nextMatch, resultSummary } from '@/lib/tournament';
import {
  MatchCard,
  PointsTables,
  TopPerformers,
} from '@/components/tournament/TournamentBits';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function PublicTournament() {
  const { eventId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: res } = await axios.get(`${API}/events/${eventId}/tournament`);
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) {
          setError(
            err.response?.status === 404
              ? 'Tournament not found.'
              : 'Could not load the tournament right now — please try again.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  const matches = data?.matches || [];
  const live = matches.find((m) => m.status === 'live');
  const next = nextMatch(matches);
  const featured = live || next;
  const latestResult = [...matches]
    .filter((m) => m.status === 'completed' && resultSummary(m))
    .sort((a, b) => (b.match_number ?? 0) - (a.match_number ?? 0))[0];
  const dayGroups = groupMatchesByDay(matches);
  const venue = matches.find((m) => m.venue)?.venue;

  return (
    <div className="app-bg min-h-screen text-white">
      <div className="mx-auto max-w-3xl px-4 py-8">
        <header className="text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-red-300">
            PowerAuction · Tournament
          </p>
          <h1 className="mt-2 flex items-center justify-center gap-2 text-3xl font-extrabold sm:text-4xl">
            <Trophy className="h-8 w-8 text-amber-300" aria-hidden />
            {data?.event?.name || 'Tournament'}
          </h1>
          {venue && <p className="mt-1 text-sm text-white/60">{venue}</p>}
        </header>

        {loading ? (
          <p className="mt-10 text-center text-white/60">Loading…</p>
        ) : error ? (
          <p className="mt-10 text-center text-white/70">{error}</p>
        ) : matches.length === 0 ? (
          <p className="mt-10 text-center text-white/70">
            Fixtures will appear here once the tournament schedule is published.
          </p>
        ) : (
          <div className="mt-8 space-y-8">
            {featured && (
              <section aria-label={live ? 'Live match' : 'Next match'}>
                <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/50">
                  {live ? '● Live now' : 'Next up'}
                </h2>
                <MatchCard match={featured} highlight={!live} showChecklist={false} showOfficials />
                {latestResult && latestResult.id !== featured.id && (
                  <p className="mt-3 text-center text-sm text-white/70">
                    Latest result: <span className="font-semibold text-white">{resultSummary(latestResult)}</span>
                    {latestResult.man_of_match
                      ? ` · Man of the match: ${latestResult.man_of_match}`
                      : ''}
                  </p>
                )}
              </section>
            )}

            <section aria-label="Points tables">
              <PointsTables groups={data?.points_table?.groups || []} />
            </section>

            <section aria-label="Fixtures and results">
              <h2 className="mb-3 text-xl font-bold">Fixtures &amp; results</h2>
              <div className="space-y-6">
                {dayGroups.map((group) => (
                  <div key={group.key}>
                    <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/50">
                      {group.label}
                    </h3>
                    <div className="space-y-3">
                      {group.matches.map((match) => (
                        <MatchCard key={match.id} match={match} showChecklist={false} showOfficials />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section aria-label="Top performers">
              <h2 className="mb-3 text-xl font-bold">Top performers</h2>
              <TopPerformers topPerformers={data?.top_performers} />
            </section>
          </div>
        )}

        <footer className="mt-12 border-t border-white/10 pt-4 text-center text-xs text-white/40">
          Fixtures, results and points table update as each match is conducted.
        </footer>
      </div>
    </div>
  );
}
