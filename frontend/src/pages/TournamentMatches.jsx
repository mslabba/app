/**
 * Organiser fixtures board (KGRA tournament conduction) — generate
 * matches from the saved schedule, edit fixtures, assign officials,
 * see the points table and the (gated, unsent) notification log.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CalendarDays, ExternalLink, Pencil, Plus, Save, Trash2, Trophy } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';
import {
  checklistProgress,
  groupMatchesByDay,
  officialsSummary,
  resultSummary,
} from '@/lib/tournament';
import {
  ChecklistProgress,
  NotificationLog,
  PointsTables,
  StatusBadge,
} from '@/components/tournament/TournamentBits';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const inputClass = 'border-white/15 bg-white/5 text-white';
const outlineBtn = 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10';

function MatchEditForm({ match, onSave, onCancel, saving }) {
  const [form, setForm] = useState({
    date: match.date || '',
    start_time: match.start_time || '',
    venue: match.venue || '',
    team_a: match.team_a || '',
    team_b: match.team_b || '',
    umpire1: match.officials?.umpire1 || '',
    umpire2: match.officials?.umpire2 || '',
    scorer: match.officials?.scorer || '',
  });
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSave = () =>
    onSave(match.id, {
      date: form.date || null,
      start_time: form.start_time || null,
      venue: form.venue,
      team_a: form.team_a,
      team_b: form.team_b,
      officials: { umpire1: form.umpire1, umpire2: form.umpire2, scorer: form.scorer },
    });

  const field = (label, key, type = 'text') => (
    <div>
      <Label className="text-white/70">{label}</Label>
      <Input type={type} value={form[key]} onChange={set(key)} className={inputClass} />
    </div>
  );

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {field('Date', 'date', 'date')}
        {field('Start time', 'start_time', 'time')}
        {field('Venue', 'venue')}
        {field('Team A', 'team_a')}
        {field('Team B', 'team_b')}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {field('Umpire 1', 'umpire1')}
        {field('Umpire 2', 'umpire2')}
        {field('Scorer', 'scorer')}
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={handleSave} disabled={saving} className="bg-red-600 text-white hover:bg-red-700">
          <Save className="mr-1 h-4 w-4" /> {saving ? 'Saving…' : 'Save match'}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} className={outlineBtn}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ChecklistTemplateEditor({ items, onSave, saving }) {
  const [draft, setDraft] = useState(null);
  const rows = draft ?? items;

  const update = (index, field, value) =>
    setDraft(rows.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  const remove = (index) => setDraft(rows.filter((_, i) => i !== index));
  const add = () =>
    setDraft([
      ...rows,
      { key: `item-${Date.now()}`, section: rows[rows.length - 1]?.section || 'Pre-match', label: '' },
    ]);

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <h3 className="text-lg font-bold text-white">Checklist template</h3>
      <p className="mt-1 text-xs text-white/55">
        The digital checklist every match is conducted against. Editing here updates the
        template for this event.
      </p>
      <div className="mt-3 space-y-2">
        {rows.map((item, i) => (
          <div key={item.key || i} className="flex flex-wrap items-center gap-2">
            <Input
              value={item.section || ''}
              onChange={(e) => update(i, 'section', e.target.value)}
              placeholder="Section"
              aria-label={`Section for item ${i + 1}`}
              className={`${inputClass} w-36`}
            />
            <Input
              value={item.label || ''}
              onChange={(e) => update(i, 'label', e.target.value)}
              placeholder="Checklist item"
              aria-label={`Label for item ${i + 1}`}
              className={`${inputClass} min-w-[200px] flex-1`}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => remove(i)}
              aria-label={`Remove item ${i + 1}`}
              className="text-red-300 hover:text-red-200"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-white/55">No checklist items yet.</p>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={add} className={outlineBtn}>
          <Plus className="mr-1 h-4 w-4" /> Add item
        </Button>
        <Button
          size="sm"
          disabled={saving || !draft}
          onClick={async () => {
            const ok = await onSave(rows.filter((r) => r.label.trim()));
            if (ok) setDraft(null);
          }}
          className="bg-red-600 text-white hover:bg-red-700"
        >
          <Save className="mr-1 h-4 w-4" /> {saving ? 'Saving…' : 'Save template'}
        </Button>
      </div>
    </div>
  );
}

export default function TournamentMatches() {
  const { eventId } = useParams();
  const { token } = useAuth();
  const [eventName, setEventName] = useState('');
  const [matches, setMatches] = useState([]);
  const [pointsGroups, setPointsGroups] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [templateItems, setTemplateItems] = useState([]);
  const [venue, setVenue] = useState('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const headers = useCallback(
    () => ({ Authorization: `Bearer ${token}` }),
    [token]
  );

  const load = useCallback(async () => {
    if (!eventId || !token) return;
    const get = async (path) => (await axios.get(`${API}${path}`, { headers: headers() })).data;
    try {
      const event = await get(`/auctions/${eventId}`);
      setEventName(event?.name || '');
    } catch {
      /* name is cosmetic here */
    }
    const [matchesRes, pointsRes, notifRes, templateRes] = await Promise.allSettled([
      get(`/events/${eventId}/matches`),
      get(`/events/${eventId}/points-table`),
      get(`/events/${eventId}/notifications`),
      get(`/events/${eventId}/checklist-template`),
    ]);
    if (matchesRes.status === 'fulfilled') setMatches(matchesRes.value.matches || []);
    else toast.error(matchesRes.reason?.response?.data?.detail || 'Failed to load matches');
    if (pointsRes.status === 'fulfilled') setPointsGroups(pointsRes.value.groups || []);
    if (notifRes.status === 'fulfilled') setNotifications(notifRes.value.notifications || []);
    if (templateRes.status === 'fulfilled') setTemplateItems(templateRes.value.items || []);
    setLoading(false);
  }, [eventId, token, headers]);

  useEffect(() => {
    load();
  }, [load]);

  const generate = async (force) => {
    setGenerating(true);
    try {
      const body = {};
      if (venue.trim()) body.venue = venue.trim();
      if (force) body.force = true;
      const { data } = await axios.post(`${API}/events/${eventId}/matches/generate`, body, {
        headers: headers(),
      });
      setMatches(data.matches || []);
      toast.success(`${data.count ?? data.matches?.length ?? 0} matches generated from the saved schedule`);
      load();
    } catch (err) {
      const status = err.response?.status;
      if (status === 409 && !force) {
        if (
          window.confirm(
            'Matches already exist for this event. Regenerating replaces them — checklists, ' +
              'tosses and results on the current matches will be lost. Regenerate anyway?'
          )
        ) {
          await generate(true);
        }
      } else if (status === 404) {
        toast.error('No saved schedule for this event yet — generate and save the schedule first.');
      } else {
        toast.error(err.response?.data?.detail || 'Could not generate matches');
      }
    } finally {
      setGenerating(false);
    }
  };

  const saveMatch = async (matchId, patch) => {
    setSavingId(matchId);
    try {
      const { data } = await axios.patch(`${API}/events/${eventId}/matches/${matchId}`, patch, {
        headers: headers(),
      });
      setMatches((prev) => prev.map((m) => (m.id === matchId ? data : m)));
      setEditingId(null);
      toast.success('Match updated');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not update the match');
    } finally {
      setSavingId(null);
    }
  };

  const saveTemplate = async (items) => {
    setSavingTemplate(true);
    try {
      const { data } = await axios.put(
        `${API}/events/${eventId}/checklist-template`,
        { items },
        { headers: headers() }
      );
      setTemplateItems(data.items || items);
      toast.success('Checklist template saved');
      return true;
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not save the checklist template');
      return false;
    } finally {
      setSavingTemplate(false);
    }
  };

  const dayGroups = groupMatchesByDay(matches);
  const publicPath = `/tournament/${eventId}`;

  return (
    <AppShell title="Matches" subtitle={eventName}>
      <div className="container mx-auto px-4 py-8">
        <PageHeader
          title="Fixtures board"
          description={
            eventName
              ? `Tournament conduction for ${eventName}`
              : 'Fixtures, officials, points table and notifications'
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to={`/admin/events/${eventId}/matchday`}>
                <Button variant="outline" className={outlineBtn}>
                  <CalendarDays className="mr-2 h-4 w-4" /> Match day
                </Button>
              </Link>
              <a href={publicPath} target="_blank" rel="noreferrer">
                <Button variant="outline" className={outlineBtn}>
                  <ExternalLink className="mr-2 h-4 w-4" /> Public tournament page
                </Button>
              </a>
            </div>
          }
        />

        {loading ? (
          <p className="text-white/60">Loading…</p>
        ) : (
          <div className="space-y-6">
            {/* Generate from saved schedule */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <h3 className="flex items-center gap-2 text-lg font-bold text-white">
                <Trophy className="h-5 w-5 text-red-400" /> Matches from the saved schedule
              </h3>
              <p className="mt-1 text-sm text-white/60">
                One click turns the saved fixture schedule into match records — group, day,
                time and teams included. Edit any match below before publishing.
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1 sm:max-w-sm">
                  <Label className="text-white/70">Venue (optional)</Label>
                  <Input
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    placeholder="e.g. Salem SRP Ground"
                    className={inputClass}
                  />
                </div>
                <Button
                  onClick={() => generate(false)}
                  disabled={generating}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  {generating ? 'Generating…' : 'Generate matches from saved schedule'}
                </Button>
                <Link
                  to={`/admin/events/${eventId}/schedule`}
                  className="text-sm text-sky-300 hover:underline"
                >
                  View / edit the schedule
                </Link>
              </div>
              <p className="mt-2 text-xs text-white/45">
                Public page: <span className="text-white/70">{window.location.origin}{publicPath}</span>{' '}
                — share this link; no login needed.
              </p>
            </div>

            {/* Fixtures by day */}
            {matches.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-white/55">
                <p className="font-semibold text-white/80">No matches yet</p>
                <p className="mt-1 text-sm">
                  Generate them from the saved schedule above — or save a schedule first if
                  there is none.
                </p>
              </div>
            ) : (
              dayGroups.map((group) => (
                <div key={group.key} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  <h3 className="text-lg font-bold text-white">{group.label}</h3>
                  <p className="text-xs text-white/50">
                    {group.matches.length} match{group.matches.length === 1 ? '' : 'es'}
                  </p>
                  <ul className="mt-3 divide-y divide-white/10">
                    {group.matches.map((match) => {
                      const progress = checklistProgress(match);
                      const summary = resultSummary(match);
                      return (
                        <li key={match.id} className="py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="w-10 text-sm text-white/45">M{match.match_number}</span>
                            <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white/70">
                              {match.stage === 'final' ? `${match.group || ''} Final` : match.group}
                            </span>
                            <Link
                              to={`/admin/events/${eventId}/matches/${match.id}`}
                              className="font-semibold text-white hover:underline"
                            >
                              {match.team_a} vs {match.team_b}
                            </Link>
                            <span className="text-xs text-white/50">
                              {match.start_time || ''}
                              {match.end_time ? `–${match.end_time}` : ''}
                              {match.venue ? ` · ${match.venue}` : ''}
                              {match.overs ? ` · ${match.overs} overs` : ''}
                            </span>
                            <span className="ml-auto flex items-center gap-2">
                              {progress.total > 0 && (
                                <span className="text-xs text-white/55">
                                  Checklist {progress.label}
                                </span>
                              )}
                              <StatusBadge status={match.status} />
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setEditingId(editingId === match.id ? null : match.id)
                                }
                                className="text-white/70 hover:text-white"
                                aria-label={`Edit match ${match.match_number}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                            </span>
                          </div>
                          {summary && <p className="mt-1 pl-10 text-sm text-white/65">{summary}</p>}
                          {officialsSummary(match) && (
                            <p className="mt-0.5 pl-10 text-xs text-white/45">
                              {officialsSummary(match)}
                            </p>
                          )}
                          <div className="mt-2 pl-10 sm:max-w-xs">
                            <ChecklistProgress match={match} showLabel={false} />
                          </div>
                          {editingId === match.id && (
                            <MatchEditForm
                              match={match}
                              saving={savingId === match.id}
                              onCancel={() => setEditingId(null)}
                              onSave={saveMatch}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}

            <PointsTables groups={pointsGroups} />
            <NotificationLog notifications={notifications} />
            <ChecklistTemplateEditor
              items={templateItems}
              onSave={saveTemplate}
              saving={savingTemplate}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
