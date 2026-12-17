/**
 * Organiser edit mode for the tournament schedule: every fixture's
 * day, date, start/end time, group, stage, teams and venue can be
 * changed, fixtures can be added and removed, and the edited
 * schedule is saved as a whole. Teams and groups are pickers backed
 * by the event's teams / condition groups, with free text allowed so
 * placeholders ("Winner of Pro", "Winner SF1") still work.
 *
 * The draft lives here; Cancel throws it away untouched, Save hands
 * the normalised schedule to the page, which persists it (PUT) and
 * reports back warnings / match-sync state. A failed save keeps the
 * editor open with the draft intact.
 */
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Save, Trash2, X } from 'lucide-react';
import {
  addFixture,
  editableSchedule,
  normalizeEditedSchedule,
  removeFixture,
  updateFixture,
  validateEditedSchedule,
} from '@/lib/scheduleEditing';

const inputClass = 'border-white/15 bg-white/5 text-white';
const labelClass = 'text-xs text-white/60';

function Field({ label, children }) {
  return (
    <div className="space-y-1">
      <Label className={labelClass}>{label}</Label>
      {children}
    </div>
  );
}

export default function ScheduleFixtureEditor({ schedule, teamNames = [], onSave, onCancel }) {
  const [draft, setDraft] = useState(() => editableSchedule(schedule));
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);

  const fixtures = useMemo(
    () => (draft.days || []).flatMap((day) => day.matches || []),
    [draft]
  );

  const teamOptions = useMemo(() => {
    const names = new Set(teamNames.filter(Boolean));
    (draft.conditions?.groups || []).forEach((group) =>
      (group.teams || []).forEach((team) => names.add(team))
    );
    fixtures.forEach((fixture) => {
      if (fixture.team_a) names.add(fixture.team_a);
      if (fixture.team_b) names.add(fixture.team_b);
    });
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [draft.conditions, fixtures, teamNames]);

  const groupOptions = useMemo(() => {
    const names = new Set((draft.conditions?.groups || []).map((g) => g.name).filter(Boolean));
    fixtures.forEach((fixture) => fixture.group && names.add(fixture.group));
    return [...names];
  }, [draft.conditions, fixtures]);

  const patch = (key, changes) => setDraft((prev) => updateFixture(prev, key, changes));

  const handleSave = async () => {
    const problems = validateEditedSchedule(draft);
    setErrors(problems);
    if (problems.length) return;
    setSaving(true);
    try {
      await onSave(normalizeEditedSchedule(draft));
    } catch (err) {
      setErrors([err?.message || 'Failed to save the edited schedule']);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="schedule-fixture-editor">
      <p className="text-sm text-white/70">
        Edit the fixtures, then save. Teams can be picked from the event or typed
        freely for placeholders like “Winner of Pro”.
      </p>
      <datalist id="schedule-team-options">
        {teamOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="schedule-group-options">
        {groupOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {errors.length > 0 && (
        <div className="rounded-lg border border-red-400/40 bg-red-500/10 p-3">
          {errors.map((error) => (
            <p key={error} className="text-sm text-red-200">{error}</p>
          ))}
        </div>
      )}

      {fixtures.map((fixture, index) => (
        <div key={fixture._key} className="space-y-3 rounded-lg border border-white/10 p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Fixture {index + 1}</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-red-300 hover:text-red-200"
              disabled={fixtures.length <= 1}
              onClick={() => setDraft((prev) => removeFixture(prev, fixture._key))}
              aria-label={`Remove fixture ${index + 1}`}
            >
              <Trash2 className="mr-1 h-4 w-4" /> Remove
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Day">
              <Input
                type="number"
                min="1"
                aria-label={`Fixture ${index + 1} day`}
                value={fixture.day}
                onChange={(e) => patch(fixture._key, { day: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Date">
              <Input
                type="date"
                aria-label={`Fixture ${index + 1} date`}
                value={fixture.date || ''}
                onChange={(e) => patch(fixture._key, { date: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Start time">
              <Input
                type="time"
                aria-label={`Fixture ${index + 1} start time`}
                value={fixture.start_time || ''}
                onChange={(e) => patch(fixture._key, { start_time: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="End time">
              <Input
                type="time"
                aria-label={`Fixture ${index + 1} end time`}
                value={fixture.end_time || ''}
                onChange={(e) => patch(fixture._key, { end_time: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Group">
              <Input
                list="schedule-group-options"
                aria-label={`Fixture ${index + 1} group`}
                value={fixture.group || ''}
                onChange={(e) => patch(fixture._key, { group: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Stage">
              <select
                aria-label={`Fixture ${index + 1} stage`}
                value={fixture.stage || 'group'}
                onChange={(e) => patch(fixture._key, { stage: e.target.value })}
                className="flex h-9 w-full rounded-md border border-white/15 bg-white/5 px-3 text-sm text-white"
              >
                <option value="group">Group</option>
                <option value="final">Final</option>
              </select>
            </Field>
            <Field label="Team A">
              <Input
                list="schedule-team-options"
                aria-label={`Fixture ${index + 1} team A`}
                value={fixture.team_a || ''}
                onChange={(e) => patch(fixture._key, { team_a: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Team B">
              <Input
                list="schedule-team-options"
                aria-label={`Fixture ${index + 1} team B`}
                value={fixture.team_b || ''}
                onChange={(e) => patch(fixture._key, { team_b: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Venue">
              <Input
                aria-label={`Fixture ${index + 1} venue`}
                value={fixture.venue || ''}
                onChange={(e) => patch(fixture._key, { venue: e.target.value })}
                placeholder="e.g. Salem SRP Ground"
                className={inputClass}
              />
            </Field>
            <Field label="Overs">
              <Input
                type="number"
                min="1"
                aria-label={`Fixture ${index + 1} overs`}
                value={fixture.overs}
                onChange={(e) => patch(fixture._key, { overs: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
        </div>
      ))}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-white/15 bg-white/5 text-white/85 hover:bg-white/10"
          onClick={() => setDraft((prev) => addFixture(prev))}
        >
          <Plus className="mr-1 h-4 w-4" /> Add fixture
        </Button>
        <span className="flex-1" />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-white/15 bg-white/5 text-white/85 hover:bg-white/10"
          onClick={onCancel}
          disabled={saving}
        >
          <X className="mr-1 h-4 w-4" /> Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          className="bg-red-600 text-white hover:bg-red-700"
          onClick={handleSave}
          disabled={saving}
        >
          <Save className="mr-1 h-4 w-4" /> {saving ? 'Saving…' : 'Save edited schedule'}
        </Button>
      </div>
    </div>
  );
}
