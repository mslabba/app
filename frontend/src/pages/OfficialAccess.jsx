/**
 * Official access entry — private link + PIN, no account.
 * Opening the link shows who it is for and the fixture, then the
 * PIN screen. A correct PIN opens the scoped match-day view for
 * that one match (checklist, toss, XI, result, close). Revoked or
 * expired links show a plain message and no data.
 */
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { KeyRound, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import MatchConduct from '@/components/tournament/MatchConduct';
import { PIN_LENGTH, isValidPin } from '@/lib/officialAccess';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const inputClass = 'border-white/15 bg-white/5 text-white';

export default function OfficialAccess() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [session, setSession] = useState(() => {
    try {
      return sessionStorage.getItem(`official-session-${token}`) || '';
    } catch {
      return '';
    }
  });
  const [actorLabel, setActorLabel] = useState('');

  const headers = useCallback(
    () => ({ 'X-Official-Session': session }),
    [session]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get(`${API}/official-access/${token}`);
        if (!cancelled) setInfo(data);
      } catch (err) {
        if (!cancelled) {
          setError(
            err.response?.data?.detail ||
              'This official link is not valid — ask the organiser for a new one.'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // A stored session may have expired or been revoked since.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get(`${API}/official-access/${token}/match`, {
          headers: { 'X-Official-Session': session },
        });
        if (!cancelled) setActorLabel(data.actor?.label || '');
      } catch {
        if (!cancelled) {
          setSession('');
          try {
            sessionStorage.removeItem(`official-session-${token}`);
          } catch {
            /* storage unavailable */
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, session]);

  const verify = async () => {
    if (!isValidPin(pin)) {
      setPinError(`Enter the ${PIN_LENGTH}-digit PIN the organiser shared with you.`);
      return;
    }
    setVerifying(true);
    setPinError('');
    try {
      const { data } = await axios.post(`${API}/official-access/${token}/verify`, { pin });
      setActorLabel(data.actor?.label || '');
      setSession(data.session_token);
      try {
        sessionStorage.setItem(`official-session-${token}`, data.session_token);
      } catch {
        /* storage unavailable — session still works for this visit */
      }
    } catch (err) {
      setPinError(err.response?.data?.detail || 'Could not verify the PIN — try again.');
    } finally {
      setVerifying(false);
    }
  };

  if (error) {
    return (
      <div className="app-bg min-h-screen text-white">
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <Trophy className="mx-auto h-10 w-10 text-red-400" />
          <h1 className="mt-4 text-xl font-bold">Official access</h1>
          <p className="mt-2 text-white/65">{error}</p>
        </div>
      </div>
    );
  }

  if (session && actorLabel) {
    return (
      <div className="app-bg min-h-screen text-white">
        <div className="mx-auto max-w-2xl px-0 py-2">
          <p className="px-4 pt-4 text-xs font-bold uppercase tracking-wider text-red-300">
            Official match access
          </p>
          <MatchConduct
            matchPath={`/official-access/${token}`}
            loadPath={`/official-access/${token}/match`}
            headers={headers}
            actorName={actorLabel}
            officialMode
          />
        </div>
      </div>
    );
  }

  const match = info?.match;
  return (
    <div className="app-bg min-h-screen text-white">
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-300">
            <KeyRound className="h-4 w-4" /> Official access
          </p>
          {info ? (
            <>
              <h1 className="mt-3 text-xl font-bold">
                {info.official_name} · {info.role_label}
              </h1>
              {match && (
                <p className="mt-1 text-sm text-white/65">
                  Match {match.match_number}
                  {match.group ? ` · ${match.group}` : ''} — {match.team_a} vs {match.team_b}
                  {match.date ? ` · ${match.date}` : ''}
                  {match.start_time ? ` · ${match.start_time}` : ''}
                  {match.venue ? ` · ${match.venue}` : ''}
                </p>
              )}
              <div className="mt-5">
                <Label className="text-white/70">Enter your {PIN_LENGTH}-digit PIN</Label>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={PIN_LENGTH}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => e.key === 'Enter' && verify()}
                  placeholder="••••••"
                  aria-label="PIN"
                  className={`${inputClass} mt-1 text-center text-2xl tracking-[0.5em]`}
                />
                {pinError && <p className="mt-2 text-sm text-red-300">{pinError}</p>}
                <Button
                  onClick={verify}
                  disabled={verifying}
                  className="mt-4 w-full bg-red-600 text-white hover:bg-red-700"
                >
                  {verifying ? 'Checking…' : 'Open my match'}
                </Button>
                <p className="mt-3 text-center text-xs text-white/45">
                  No account needed. This link opens only your match.
                </p>
              </div>
            </>
          ) : (
            <p className="mt-3 text-white/60">Loading…</p>
          )}
        </div>
      </div>
    </div>
  );
}
