/**
 * Official match-day screen (mobile-first) — today's matches, or all
 * matches grouped by day while tournament dates are unconfirmed.
 * Tap a match to open its checklist, toss, XIs and result entry.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { LayoutGrid } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';
import { nextMatch, todaysMatches } from '@/lib/tournament';
import { MatchCard } from '@/components/tournament/TournamentBits';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function MatchDay() {
  const { eventId } = useParams();
  const { token } = useAuth();
  const [eventName, setEventName] = useState('');
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!eventId || !token) return;
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };
    (async () => {
      try {
        const eventRes = await axios.get(`${API}/auctions/${eventId}`, { headers });
        if (!cancelled) setEventName(eventRes.data?.name || '');
      } catch {
        /* name is cosmetic here */
      }
      try {
        const { data } = await axios.get(`${API}/events/${eventId}/matches`, { headers });
        if (!cancelled) setMatches(data.matches || []);
      } catch (err) {
        if (!cancelled) {
          toast.error(err.response?.data?.detail || 'Failed to load matches');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, token]);

  const view = todaysMatches(matches);
  const next = nextMatch(view.matches);
  const venue = view.matches.find((m) => m.venue)?.venue;

  return (
    <AppShell title="Match day" subtitle={eventName}>
      <div className="container mx-auto max-w-2xl px-4 py-6">
        <PageHeader
          title={view.isToday ? "Today's matches" : 'Match day'}
          description={
            view.isToday
              ? `${view.matches.length} match${view.matches.length === 1 ? '' : 'es'} today${venue ? ` · ${venue}` : ''}`
              : 'No matches dated today — showing all fixtures by day. Tap a match to conduct it.'
          }
          actions={
            <Link to={`/admin/events/${eventId}/matches`}>
              <Button
                variant="outline"
                className="border-white/15 bg-white/5 text-white/85 hover:bg-white/10"
              >
                <LayoutGrid className="mr-2 h-4 w-4" /> Fixtures board
              </Button>
            </Link>
          }
        />

        {loading ? (
          <p className="text-white/60">Loading…</p>
        ) : matches.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-white/55">
            <p className="font-semibold text-white/80">No matches yet</p>
            <p className="mt-1 text-sm">
              Generate matches from the saved schedule on the{' '}
              <Link to={`/admin/events/${eventId}/matches`} className="text-sky-300 hover:underline">
                fixtures board
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {view.groups.map((group) => (
              <section key={group.key}>
                {!view.isToday && (
                  <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/50">
                    {group.label}
                  </h2>
                )}
                <div className="space-y-3">
                  {group.matches.map((match) => (
                    <MatchCard
                      key={match.id}
                      match={match}
                      to={`/admin/events/${eventId}/matches/${match.id}`}
                      highlight={next?.id === match.id}
                      showOfficials
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
