/**
 * Organiser match edit form (fixtures board) — fixture details plus
 * per-match officials assignment: umpires, scorer, commentator,
 * live-streaming operator and photographer, all by name.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Save } from 'lucide-react';
import {
  OFFICIAL_ROLES,
  buildOfficialsPayload,
  officialsFormFromMatch,
} from '@/lib/tournament';

const inputClass = 'border-white/15 bg-white/5 text-white';
const outlineBtn = 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10';

export default function MatchEditForm({ match, onSave, onCancel, saving }) {
  const [form, setForm] = useState({
    date: match.date || '',
    start_time: match.start_time || '',
    venue: match.venue || '',
    team_a: match.team_a || '',
    team_b: match.team_b || '',
    ...officialsFormFromMatch(match),
  });
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSave = () =>
    onSave(match.id, {
      date: form.date || null,
      start_time: form.start_time || null,
      venue: form.venue,
      team_a: form.team_a,
      team_b: form.team_b,
      officials: buildOfficialsPayload(form),
    });

  const field = (label, key, type = 'text') => (
    <div>
      <Label className="text-white/70">{label}</Label>
      <Input
        type={type}
        value={form[key]}
        onChange={set(key)}
        aria-label={label}
        className={inputClass}
      />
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
        {OFFICIAL_ROLES.map(({ key, label }) => (
          <div key={key}>{field(label, key)}</div>
        ))}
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
