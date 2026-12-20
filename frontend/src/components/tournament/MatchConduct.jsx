/**
 * Match conduction (mobile-first) — status line, toss entry,
 * playing XI lock, the digital checklist, result entry (manual or
 * pre-filled from a CricHeroes photo — a parse is never auto-saved)
 * and close. A match cannot close until every checklist item is
 * ticked.
 *
 * Shared by the organiser match page and the official link+PIN view.
 * officialMode scopes the UI to the official's one match: no
 * abandon, no status button, conducting-as is fixed to the grant's
 * name + role (the server stamps attribution regardless of what
 * the client sends). Authorisation is enforced server-side; this
 * only hides what an official cannot do anyway.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ArrowLeft, Camera, Check, Lock, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import {
  STATUS_STEPS,
  applyParseToResultForm,
  buildResultPayload,
  checklistItemWho,
  checklistProgress,
  closeMatchState,
  emptyResultForm,
  formatDateTime,
  groupChecklistBySection,
  officialsSummary,
  oversError,
  resultFormFromMatch,
  resultSummary,
  statusStepIndex,
  tossSummary,
  validateResultForm,
  xiLockState,
} from '@/lib/tournament';
import { ChecklistProgress, StatusBadge } from '@/components/tournament/TournamentBits';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const inputClass = 'border-white/15 bg-white/5 text-white';
const outlineBtn = 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10';
const cardClass = 'rounded-2xl border border-white/10 bg-white/5 p-4';

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-4 py-2 text-sm font-bold transition ${
        active
          ? 'border-red-500 bg-red-600 text-white'
          : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  );
}

function PlayingXISection({ side, teamName, squad, xi, onSave, saving, conductingAs }) {
  // squad: null = could not load (free-text fallback); [] = loaded but empty
  const [selected, setSelected] = useState(() => new Set((xi?.players || []).map((p) => p.id || p.name)));
  const [freeText, setFreeText] = useState(() =>
    (xi?.players || []).map((p) => p.name).join('\n')
  );

  useEffect(() => {
    setSelected(new Set((xi?.players || []).map((p) => p.id || p.name)));
    setFreeText((xi?.players || []).map((p) => p.name).join('\n'));
    // Re-sync only when the saved XI changes identity (lock/unlock/save).
  }, [xi?.locked, xi?.locked_at]);

  const freeNames = freeText.split('\n').map((n) => n.trim()).filter(Boolean);
  const useFreeText = squad === null;
  const selectedPlayers = useFreeText
    ? freeNames.map((name) => ({ name }))
    : (squad || [])
        .filter((p) => selected.has(p.id || p.name))
        .map((p) => ({ id: p.id, name: p.name }));
  const count = selectedPlayers.length;
  const lockState = xiLockState(count, useFreeText ? null : squad?.length);
  // Free-text fallback: squad size unknown, so fewer than 11 needs an
  // explicit confirm with the warning instead of a hard block.
  const canLock = lockState.canLock || (useFreeText && count > 0 && count < 11);

  const toggle = (player) => {
    const key = player.id || player.name;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (next.size >= 11) {
        toast.error('Already 11 selected — deselect someone first.');
        return prev;
      } else next.add(key);
      return next;
    });
  };

  const save = (locked) => {
    if (
      locked &&
      count < 11 &&
      !window.confirm(
        `Lock an XI of only ${count}? A playing XI is 11 — do this only if the squad itself is smaller.`
      )
    ) {
      return;
    }
    onSave(side, selectedPlayers, locked, conductingAs);
  };

  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-bold text-white">{teamName}</h4>
        <span className="rounded-full border border-sky-400/40 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-200">
          {count} / 11
        </span>
      </div>

      {xi?.locked ? (
        <div className="mt-2">
          <ol className="space-y-1 text-sm text-white/85">
            {(xi.players || []).map((p, i) => (
              <li key={p.id || p.name}>
                <span className="mr-2 text-white/40">{i + 1}</span>
                {p.name}
              </li>
            ))}
          </ol>
          <p className="mt-2 flex items-center gap-1 text-xs text-emerald-300">
            <Lock className="h-3.5 w-3.5" /> XI locked
            {xi.locked_by ? ` by ${xi.locked_by}` : ''}
            {xi.locked_at ? ` · ${formatDateTime(xi.locked_at)}` : ''}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => onSave(side, xi.players || [], false, conductingAs)}
            className={`${outlineBtn} mt-2`}
          >
            Unlock to edit
          </Button>
        </div>
      ) : (
        <div className="mt-2">
          {useFreeText ? (
            <div>
              <Label className="text-white/70">
                Playing XI — one name per line (squad could not be loaded)
              </Label>
              <Textarea
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                rows={6}
                placeholder={'Player 1\nPlayer 2\n…'}
                className={inputClass}
              />
            </div>
          ) : squad.length === 0 ? (
            <p className="text-sm text-white/55">
              No auction squad found for this team — check the team name on the fixtures board.
            </p>
          ) : (
            <div className="space-y-1.5">
              {squad.map((player, i) => {
                const active = selected.has(player.id || player.name);
                return (
                  <button
                    key={player.id || player.name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle(player)}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition ${
                      active
                        ? 'border-sky-400/60 bg-sky-500/10 text-white'
                        : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className={`grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-bold ${
                        active ? 'bg-sky-400 text-sky-950' : 'bg-white/10 text-white/60'
                      }`}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="flex-1">{player.name}</span>
                    {player.position && (
                      <span className="text-[11px] font-bold uppercase tracking-wide text-white/40">
                        {player.position}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {lockState.warning && (
            <p className="mt-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {lockState.warning}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={saving || !canLock}
              onClick={() => save(true)}
              className="bg-red-600 text-white hover:bg-red-700 disabled:opacity-40"
            >
              <Lock className="mr-1 h-4 w-4" /> {lockState.message}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving || count === 0}
              onClick={() => save(false)}
              className={outlineBtn}
            >
              Save without locking
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MatchConduct({
  matchPath,
  loadPath = null,
  headers,
  eventId = null,
  actorName = null,
  officialMode = false,
  backTo = null,
  backLabel = 'Match day',
}) {
  const [match, setMatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [conductingAs, setConductingAs] = useState(actorName || '');
  const [tossWinner, setTossWinner] = useState('');
  const [tossDecision, setTossDecision] = useState('bat');
  const [squads, setSquads] = useState({ team_a: undefined, team_b: undefined });
  const [resultForm, setResultForm] = useState(() => emptyResultForm(null));
  const [resultErrors, setResultErrors] = useState([]);
  const [parseNotes, setParseNotes] = useState([]);
  const [parsePhotoUrl, setParsePhotoUrl] = useState('');
  const [parsedToss, setParsedToss] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [busy, setBusy] = useState('');
  const formInitialisedFor = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (actorName && !conductingAs) setConductingAs(actorName);
  }, [actorName]);

  // Official responses wrap the match ({match, actor, squads});
  // organiser responses are the match itself.
  const unwrap = useCallback((data) => {
    if (data?.squads) setSquads(data.squads);
    return data?.match || data;
  }, []);

  const applyMatch = useCallback(
    (data, { resetForm = false } = {}) => {
      setMatch(data);
      if (data.toss?.winner) {
        setTossWinner(data.toss.winner);
        setTossDecision(data.toss.decision || 'bat');
      }
      if (resetForm || formInitialisedFor.current !== data.id) {
        setResultForm(resultFormFromMatch(data));
        formInitialisedFor.current = data.id;
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get(`${API}${loadPath || matchPath}`, { headers: headers() });
        if (!cancelled) applyMatch(unwrap(data));
      } catch (err) {
        if (!cancelled) toast.error(err.response?.data?.detail || 'Failed to load the match');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchPath, loadPath]);

  // Playing XI is picked from each team's auction squad (sold players
  // of that team). If the squad cannot be loaded, the XI section
  // falls back to free-text name entry.
  useEffect(() => {
    if (!match || officialMode || !eventId || squads.team_a !== undefined) return;
    let cancelled = false;
    (async () => {
      const loadSquad = async (teamId, teamName) => {
        try {
          let id = teamId;
          if (!id) {
            const { data: teams } = await axios.get(`${API}/teams/event/${eventId}`, {
              headers: headers(),
            });
            id = (teams || []).find(
              (t) => t.name?.toLowerCase() === teamName?.toLowerCase()
            )?.id;
          }
          if (!id) return null;
          const { data: players } = await axios.get(`${API}/teams/${id}/players`, {
            headers: headers(),
          });
          return players || [];
        } catch {
          return null;
        }
      };
      const [a, b] = await Promise.all([
        loadSquad(match.team_a_id, match.team_a),
        loadSquad(match.team_b_id, match.team_b),
      ]);
      if (!cancelled) setSquads({ team_a: a, team_b: b });
    })();
    return () => {
      cancelled = true;
    };
  }, [match?.id, officialMode, eventId]);

  const call = async (key, request, successMessage) => {
    setBusy(key);
    try {
      const { data } = await request();
      applyMatch(unwrap(data), { resetForm: key === 'result' });
      if (successMessage) toast.success(successMessage);
      return data;
    } catch (err) {
      const detail = err.response?.data?.detail;
      toast.error(
        typeof detail === 'string' ? detail : 'Something went wrong — check and try again'
      );
      return null;
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return <p className="px-4 py-8 text-white/60">Loading…</p>;
  }
  if (!match) {
    return (
      <div className="px-4 py-8 text-white/70">
        <p>Match not found.</p>
        {backTo && (
          <Link to={backTo} className="text-sky-300 hover:underline">
            Back to {backLabel.toLowerCase()}
          </Link>
        )}
      </div>
    );
  }

  const progress = checklistProgress(match);
  const closeState = closeMatchState(match);
  const step = statusStepIndex(match.status);
  const summary = resultSummary(match);

  const saveToss = () => {
    if (!tossWinner) {
      toast.error('Pick the toss winner first');
      return;
    }
    call(
      'toss',
      () =>
        axios.post(
          `${API}${matchPath}/toss`,
          { winner: tossWinner, decision: tossDecision, recorded_by: conductingAs },
          { headers: headers() }
        ),
      'Toss saved — playing XIs unlocked'
    );
  };

  const saveXI = (side, players, locked, lockedBy) =>
    call(
      `xi-${side}`,
      () =>
        axios.put(
          `${API}${matchPath}/playing-xi`,
          { side, players, locked, locked_by: lockedBy },
          { headers: headers() }
        ),
      locked ? 'Playing XI locked' : 'Playing XI saved'
    );

  const toggleChecklist = (item) =>
    call(item.key, () =>
      item.done
        ? axios.post(`${API}${matchPath}/checklist/${item.key}/untick`, {}, { headers: headers() })
        : axios.post(
            `${API}${matchPath}/checklist/${item.key}/tick`,
            { ticked_by: conductingAs },
            { headers: headers() }
          )
    );

  const setStatus = (status) =>
    call('status', () =>
      axios.post(`${API}${matchPath}/status`, { status }, { headers: headers() })
    );

  const abandon = () => {
    const reason = window.prompt('Abandon this match? Reason (optional):');
    if (reason === null) return;
    call(
      'abandon',
      () =>
        axios.post(`${API}${matchPath}/abandon`, { reason }, { headers: headers() }),
      'Match abandoned'
    );
  };

  const close = async () => {
    setBusy('close');
    try {
      const { data } = await axios.post(`${API}${matchPath}/close`, {}, { headers: headers() });
      applyMatch(unwrap(data));
      toast.success('Match closed — checklist log saved as the audit trail');
    } catch (err) {
      const detail = err.response?.data?.detail;
      const remaining =
        err.response?.data?.remaining || err.response?.data?.remaining_items || detail?.remaining;
      toast.error(
        typeof detail === 'string'
          ? detail
          : remaining
            ? `Cannot close yet — ${remaining.length ?? remaining} checklist item(s) remaining`
            : 'Cannot close yet — every checklist item must be ticked first'
      );
    } finally {
      setBusy('');
    }
  };

  const handlePhoto = async (file) => {
    if (!file) return;
    setParsing(true);
    setParseNotes([]);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await axios.post(`${API}${matchPath}/result/parse-photo`, formData, {
        headers: { ...headers(), 'Content-Type': 'multipart/form-data' },
      });
      const applied = applyParseToResultForm(resultForm, data);
      setResultForm(applied.form);
      setParseNotes(applied.notes || []);
      setParsePhotoUrl(applied.photoUrl || '');
      setParsedToss(applied.parsedToss);
      toast.success('Photo read — check every field, correct anything, then save the result');
    } catch (err) {
      // Parse failure falls back cleanly to the manual form; anything
      // already typed stays put.
      setParseNotes([
        err.response?.data?.detail ||
          'Could not read that photo — enter the result manually below.',
      ]);
      toast.error('Could not read the photo — enter the result manually');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveResult = () => {
    const errors = validateResultForm(resultForm, match);
    setResultErrors(errors);
    if (errors.length) {
      toast.error('Check the result form — some fields need fixing');
      return;
    }
    call(
      'result',
      () =>
        axios.post(`${API}${matchPath}/result`, buildResultPayload(resultForm), {
          headers: headers(),
        }),
      'Result saved — points table updated'
    );
  };

  const setInnings = (index, field, value) =>
    setResultForm((form) => ({
      ...form,
      innings: form.innings.map((inn, i) => (i === index ? { ...inn, [field]: value } : inn)),
    }));
  const setResultField = (field, value) =>
    setResultForm((form) => ({ ...form, [field]: value }));

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6">
        {backTo && (
          <Link
            to={backTo}
            className="inline-flex items-center gap-1 text-sm text-sky-300 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> {backLabel}
          </Link>
        )}

        {/* Header / status line */}
        <div className={cardClass}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white">
                {match.team_a} <span className="font-normal text-white/40">vs</span> {match.team_b}
              </h2>
              <p className="mt-0.5 text-sm text-white/55">
                {match.day ? `Day ${match.day} · ` : ''}
                {match.date ? `${match.date} · ` : ''}
                {match.start_time || ''}
                {match.venue ? ` · ${match.venue}` : ''}
                {match.overs ? ` · ${match.overs} overs` : ''}
                {match.stage === 'final' ? ' · Final' : ''}
              </p>
            </div>
            <StatusBadge status={match.status} />
          </div>

          <div className="mt-4" aria-label={`Status: ${STATUS_STEPS[step]}`}>
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide">
              {STATUS_STEPS.map((label, i) => (
                <span key={label} className={i <= step ? 'text-red-300' : 'text-white/35'}>
                  {label}
                </span>
              ))}
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-red-500 transition-all"
                style={{ width: `${((step + 1) / STATUS_STEPS.length) * 100}%` }}
              />
            </div>
          </div>

          {summary && <p className="mt-3 font-semibold text-emerald-300">{summary}</p>}
          {match.man_of_match && (
            <p className="mt-1 text-sm text-white/70">
              Man of the match: {match.man_of_match}
              {match.top_batter ? ` · Top batter: ${match.top_batter}` : ''}
              {match.top_bowler ? ` · Top bowler: ${match.top_bowler}` : ''}
            </p>
          )}
          {tossSummary(match) && <p className="mt-1 text-sm text-white/65">{tossSummary(match)}</p>}
          {officialsSummary(match) && (
            <p className="mt-1 text-sm text-white/55">{officialsSummary(match)}</p>
          )}
          {match.closed_at && (
            <p className="mt-2 text-sm font-semibold text-emerald-300">
              Match closed · {formatDateTime(match.closed_at)}
            </p>
          )}

          {officialMode ? (
            <p className="mt-4 text-sm text-white/65">
              Conducting as{' '}
              <span className="font-semibold text-white">{conductingAs}</span> — stamped
              on the toss, XI locks and every checklist tick.
            </p>
          ) : (
            <div className="mt-4 max-w-xs">
              <Label className="text-white/70">Conducting as (your name)</Label>
              <Input
                value={conductingAs}
                onChange={(e) => setConductingAs(e.target.value)}
                placeholder="e.g. R. Kumar"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-white/45">
                Stamped on the toss, XI locks and every checklist tick.
              </p>
            </div>
          )}

          {!officialMode && (match.status === 'scheduled' || match.status === 'toss') && (
            <Button
              onClick={() => setStatus('live')}
              disabled={busy === 'status'}
              className="mt-4 bg-red-600 text-white hover:bg-red-700"
            >
              Start match · go live
            </Button>
          )}
        </div>

        {/* Toss */}
        <section className={cardClass} aria-label="Toss">
          <h3 className="text-lg font-bold text-white">Toss</h3>
          <p className="mt-2 text-xs font-bold uppercase tracking-wide text-white/50">
            Who won the toss?
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {[match.team_a, match.team_b].map((team) => (
              <Chip key={team} active={tossWinner === team} onClick={() => setTossWinner(team)}>
                {team}
              </Chip>
            ))}
          </div>
          <p className="mt-3 text-xs font-bold uppercase tracking-wide text-white/50">Decision</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <Chip active={tossDecision === 'bat'} onClick={() => setTossDecision('bat')}>
              Bat first
            </Chip>
            <Chip active={tossDecision === 'bowl'} onClick={() => setTossDecision('bowl')}>
              Bowl first
            </Chip>
          </div>
          {tossWinner && (
            <p className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-200">
              {tossWinner} won the toss and chose to {tossDecision} first.
            </p>
          )}
          <Button
            onClick={saveToss}
            disabled={busy === 'toss'}
            className="mt-3 w-full bg-red-600 text-white hover:bg-red-700 sm:w-auto"
          >
            {busy === 'toss' ? 'Saving…' : match.toss ? 'Update toss' : 'Save toss · unlock playing XIs'}
          </Button>
        </section>

        {/* Playing XIs */}
        <section className={cardClass} aria-label="Playing XIs">
          <h3 className="text-lg font-bold text-white">Playing XIs</h3>
          <p className="mt-1 text-sm text-white/55">
            Picked from each team&apos;s auction squad. The XI locks at exactly 11.
          </p>
          <div className="mt-3 space-y-3">
            {squads.team_a === undefined ? (
              <p className="text-sm text-white/55">Loading squads…</p>
            ) : (
              <>
                <PlayingXISection
                  side="team_a"
                  teamName={match.team_a}
                  squad={squads.team_a}
                  xi={match.playing_xi?.team_a}
                  onSave={saveXI}
                  saving={busy === 'xi-team_a'}
                  conductingAs={conductingAs}
                />
                <PlayingXISection
                  side="team_b"
                  teamName={match.team_b}
                  squad={squads.team_b}
                  xi={match.playing_xi?.team_b}
                  onSave={saveXI}
                  saving={busy === 'xi-team_b'}
                  conductingAs={conductingAs}
                />
              </>
            )}
          </div>
        </section>

        {/* Checklist */}
        <section className={cardClass} aria-label="Match checklist">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-lg font-bold text-white">Match checklist</h3>
            <span className="text-sm text-white/60">
              {progress.done} of {progress.total} done
            </span>
          </div>
          <div className="mt-2">
            <ChecklistProgress match={match} showLabel={false} />
          </div>
          <div className="mt-4 space-y-4">
            {groupChecklistBySection(match.checklist).map((group) => (
              <div key={group.section}>
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  {group.section}
                </h4>
                <div className="mt-2 space-y-2">
                  {group.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={!!item.done}
                      disabled={busy === item.key}
                      onClick={() => toggleChecklist(item)}
                      className={`flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                        item.done
                          ? 'border-emerald-400/50 bg-emerald-500/5'
                          : 'border-white/10 bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className={`mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-md border-2 ${
                          item.done
                            ? 'border-emerald-400 bg-emerald-400 text-emerald-950'
                            : 'border-white/30 text-transparent'
                        }`}
                      >
                        <Check className="h-4 w-4" />
                      </span>
                      <span>
                        <span className="block text-sm font-semibold text-white">{item.label}</span>
                        <span
                          className={`block text-xs ${item.done ? 'text-emerald-300' : 'text-white/45'}`}
                        >
                          {checklistItemWho(item)}
                          {item.note ? ` · ${item.note}` : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {progress.total === 0 && (
              <p className="text-sm text-white/55">No checklist on this match yet.</p>
            )}
          </div>
        </section>

        {/* Result entry */}
        <section className={cardClass} aria-label="Result entry">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white">
            <Trophy className="h-5 w-5 text-amber-300" /> Enter result
          </h3>

          <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-sm font-semibold text-white">Upload CricHeroes photo</p>
            <p className="mt-0.5 text-xs text-white/55">
              Photograph the CricHeroes result summary — the form below is pre-filled from it.
              Nothing is saved until you check every field and tap Save result.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              aria-label="Upload CricHeroes result photo"
              onChange={(e) => handlePhoto(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={parsing}
              onClick={() => fileInputRef.current?.click()}
              className={`${outlineBtn} mt-2`}
            >
              <Camera className="mr-2 h-4 w-4" />
              {parsing ? 'Reading photo…' : 'Upload CricHeroes photo'}
            </Button>
            {(parsePhotoUrl || resultForm.result_photo_url) && (
              <img
                src={parsePhotoUrl || resultForm.result_photo_url}
                alt="Uploaded result photo"
                className="mt-3 max-h-48 rounded-lg border border-white/15 object-contain"
              />
            )}
            {parseNotes.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-amber-200">
                {parseNotes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            )}
            {(resultForm.parsedWinner || resultForm.parsedMargin) && (
              <p className="mt-2 text-sm text-white/75">
                Photo says:{' '}
                <span className="font-semibold text-white">
                  {resultForm.parsedMargin || `${resultForm.parsedWinner} won`}
                </span>{' '}
                — confirm the scores below match.
              </p>
            )}
            {parsedToss?.winner && (
              <p className="mt-1 text-sm text-white/75">
                Photo toss: {parsedToss.winner} chose to {parsedToss.decision || 'bat'} — record
                it in the toss section above if it is not saved yet.
              </p>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {resultForm.innings.map((inn, i) => {
              const err = inn.overs !== '' ? oversError(inn.overs, match.overs) : null;
              return (
                <div key={i} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="font-bold text-white">{inn.team}</p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-white/70">Runs</Label>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={inn.runs}
                        onChange={(e) => setInnings(i, 'runs', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <Label className="text-white/70">Wickets</Label>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="10"
                        value={inn.wickets}
                        onChange={(e) => setInnings(i, 'wickets', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <Label className="text-white/70">Overs</Label>
                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder="11.3"
                        value={inn.overs}
                        onChange={(e) => setInnings(i, 'overs', e.target.value)}
                        className={inputClass}
                        aria-invalid={!!err}
                      />
                    </div>
                  </div>
                  {err && <p className="mt-1 text-xs text-red-300">{err}</p>}
                </div>
              );
            })}
            <p className="text-xs text-white/45">
              Overs as cricket notation — 11.3 means 11 overs, 3 balls.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-white/70">Outcome</Label>
                <select
                  value={resultForm.outcome}
                  onChange={(e) => setResultField('outcome', e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-white/5 px-3 py-2 text-white [&>option]:text-black"
                >
                  <option value="">Decided by scores</option>
                  <option value="tie">Tie</option>
                  <option value="no_result">No result</option>
                </select>
              </div>
              <div>
                <Label className="text-white/70">Man of the match</Label>
                <Input
                  value={resultForm.man_of_match}
                  onChange={(e) => setResultField('man_of_match', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <Label className="text-white/70">Top batter (optional)</Label>
                <Input
                  value={resultForm.top_batter}
                  onChange={(e) => setResultField('top_batter', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <Label className="text-white/70">Top bowler (optional)</Label>
                <Input
                  value={resultForm.top_bowler}
                  onChange={(e) => setResultField('top_bowler', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            {resultErrors.length > 0 && (
              <ul className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                {resultErrors.map((error, i) => (
                  <li key={i}>{error}</li>
                ))}
              </ul>
            )}

            <Button
              onClick={saveResult}
              disabled={busy === 'result'}
              className="w-full bg-red-600 text-white hover:bg-red-700"
            >
              {busy === 'result' ? 'Saving…' : 'Save result · update points table'}
            </Button>
            <p className="text-center text-xs text-white/45">
              Winner, margin, points and NRR are calculated — never typed.
            </p>
          </div>
        </section>

        {/* Abandon / close */}
        <section className={cardClass} aria-label="Close match">
          <Button
            onClick={close}
            disabled={!closeState.canClose || busy === 'close'}
            className="w-full bg-red-600 text-white hover:bg-red-700 disabled:opacity-40"
          >
            {busy === 'close' ? 'Closing…' : closeState.message}
          </Button>
          <p className="mt-2 text-center text-xs text-white/50">
            {match.closed_at
              ? 'This match is closed. The checklist log is the audit trail.'
              : closeState.canClose
                ? 'All items ticked — the match can close. The log is saved as the audit trail.'
                : `The match cannot close until every checklist item is ticked (${progress.remaining} remaining).`}
          </p>
          {!officialMode && match.status !== 'abandoned' && match.status !== 'completed' && (
            <Button
              variant="outline"
              onClick={abandon}
              disabled={busy === 'abandon'}
              className="mt-3 w-full border-red-400/30 bg-red-500/10 text-red-200 hover:bg-red-500/20"
            >
              Abandon match
            </Button>
          )}
        </section>
    </div>
  );
}
