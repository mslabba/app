/**
 * Organiser match page — AppShell wrapper around the shared match
 * conduction screen (also used, scoped, by the official link+PIN
 * view). Conducting-as defaults to the organiser's display name.
 */
import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import AppShell from '@/components/AppShell';
import MatchConduct from '@/components/tournament/MatchConduct';
import { useAuth } from '@/lib/AuthContext';

export default function MatchDetail() {
  const { eventId, matchId } = useParams();
  const { token, userProfile } = useAuth();
  const headers = useCallback(
    () => ({ Authorization: `Bearer ${token}` }),
    [token]
  );

  if (!token) {
    return (
      <AppShell title="Match">
        <p className="container mx-auto px-4 py-8 text-white/60">Loading…</p>
      </AppShell>
    );
  }
  return (
    <AppShell title="Match">
      <MatchConduct
        matchPath={`/events/${eventId}/matches/${matchId}`}
        headers={headers}
        eventId={eventId}
        actorName={userProfile?.display_name || ''}
        backTo={`/admin/events/${eventId}/matchday`}
        backLabel="Match day"
      />
    </AppShell>
  );
}
