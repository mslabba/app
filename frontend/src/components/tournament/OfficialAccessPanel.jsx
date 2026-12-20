/**
 * Organiser panel: private link + PIN per official for one match.
 * Generate/regenerate/revoke per assigned role. The link and PIN
 * are shown exactly once, for the organiser to copy and share
 * himself (e.g. WhatsApp) — nothing is sent from here.
 */
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { OFFICIAL_ROLES } from '@/lib/tournament';
import { grantByRole, grantStatusText, officialUrl, shareText } from '@/lib/officialAccess';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const outlineBtn = 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10';

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error('Copy failed — select and copy manually');
  }
}

export default function OfficialAccessPanel({ eventId, match, headers }) {
  const [grants, setGrants] = useState(null);
  const [busyRole, setBusyRole] = useState('');
  const [issued, setIssued] = useState(null); // {role, token, pin} — shown once

  const base = `/events/${eventId}/matches/${match.id}/official-access`;

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API}${base}`, { headers: headers() });
      setGrants(data.grants || []);
    } catch {
      setGrants([]);
    }
  }, [base, headers]);

  useEffect(() => {
    load();
  }, [load]);

  const generate = async (role) => {
    setBusyRole(role);
    try {
      const { data } = await axios.post(`${API}${base}`, { role }, { headers: headers() });
      setIssued({ role, token: data.token, pin: data.pin });
      toast.success('Access link generated — copy it now, it is shown only once');
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not generate access');
    } finally {
      setBusyRole('');
    }
  };

  const revoke = async (role, label) => {
    if (!window.confirm(`Revoke ${label} access for this match? Their link and PIN stop working immediately.`)) {
      return;
    }
    setBusyRole(role);
    try {
      await axios.delete(`${API}${base}/${role}`, { headers: headers() });
      if (issued?.role === role) setIssued(null);
      toast.success('Access revoked');
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not revoke access');
    } finally {
      setBusyRole('');
    }
  };

  const byRole = grantByRole(grants);
  const officials = match.officials || {};

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
      <h4 className="flex items-center gap-2 font-bold text-white">
        <KeyRound className="h-4 w-4 text-red-300" /> Official access — private link + PIN
      </h4>
      <p className="mt-1 text-xs text-white/55">
        Each official gets a private link and a 6-digit PIN — no account. The link opens
        only this match. Copy and share it yourself; nothing is sent from here. Links
        expire 24 hours after the match closes (30 days maximum).
      </p>
      <div className="mt-3 space-y-2">
        {OFFICIAL_ROLES.map(({ key, label }) => {
          const name = officials[key];
          const grant = byRole[key];
          const active = grant?.state === 'active';
          return (
            <div
              key={key}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2"
            >
              <div className="min-w-[180px] flex-1">
                <p className="text-sm font-semibold text-white">
                  {label}
                  {name ? <span className="font-normal text-white/70"> · {name}</span> : null}
                </p>
                <p className="text-xs text-white/45">
                  {name ? grantStatusText(grant) : 'Assign a name first (Edit match)'}
                </p>
              </div>
              {name && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyRole === key}
                    onClick={() => generate(key)}
                    className={outlineBtn}
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" />
                    {active ? 'Regenerate' : 'Generate link + PIN'}
                  </Button>
                  {active && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyRole === key}
                      onClick={() => revoke(key, label)}
                      className="text-red-300 hover:text-red-200"
                      aria-label={`Revoke ${label} access`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </>
              )}
              {issued?.role === key && (
                <div className="w-full rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-200">
                    Shown once — copy now
                  </p>
                  <p className="mt-1 break-all text-sm text-white">
                    {officialUrl(window.location.origin, issued.token)}
                  </p>
                  <p className="mt-1 text-sm text-white">
                    PIN: <span className="font-mono text-lg font-bold tracking-widest">{issued.pin}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() =>
                        copyText(
                          shareText({
                            origin: window.location.origin,
                            token: issued.token,
                            pin: issued.pin,
                            officialName: name,
                            roleLabel: label,
                            match,
                          }),
                          'Share message'
                        )
                      }
                      className="bg-red-600 text-white hover:bg-red-700"
                    >
                      <Copy className="mr-1 h-3.5 w-3.5" /> Copy share message
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copyText(officialUrl(window.location.origin, issued.token), 'Link')}
                      className={outlineBtn}
                    >
                      Copy link
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copyText(issued.pin, 'PIN')}
                      className={outlineBtn}
                    >
                      Copy PIN
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {grants === null && <p className="mt-2 text-xs text-white/45">Loading access…</p>}
    </div>
  );
}
