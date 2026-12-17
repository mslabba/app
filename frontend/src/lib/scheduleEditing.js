/**
 * Organiser editing of a generated/saved tournament schedule.
 *
 * Pure helpers over the schedule shape the backend uses
 * ({ conditions, days: [{ day, date, matches: [...] }], total_matches }).
 * The editor works on a draft clone: every helper returns a new
 * schedule and never mutates its input, so Cancel is simply throwing
 * the draft away. Fixtures carry a temporary `_key` while editing
 * (match numbers change as fixtures move/are removed);
 * normalizeEditedSchedule strips it and renumbers 1..N for saving.
 * The backend re-normalises and re-validates on save regardless —
 * these helpers keep the draft coherent and catch obvious mistakes
 * before the round trip.
 */

let keyCounter = 0;
const nextKey = () => `fixture-${++keyCounter}`;

const clone = (value) => JSON.parse(JSON.stringify(value));

const allFixtures = (schedule) =>
  (schedule?.days || []).flatMap((day) => day.matches || []);

/** Draft copy of a schedule with a stable key per fixture. */
export function editableSchedule(schedule) {
  const draft = clone(schedule || { days: [], total_matches: 0 });
  draft.days = (draft.days || []).map((day) => ({
    ...day,
    matches: (day.matches || []).map((match) => ({
      venue: '',
      start_time: '',
      end_time: '',
      date: day.date || '',
      ...match,
      venue: match.venue || '',
      start_time: match.start_time || '',
      end_time: match.end_time || '',
      date: match.date || day.date || '',
      _key: nextKey(),
    })),
  }));
  return draft;
}

const regroup = (draft) => {
  const byDay = new Map();
  allFixtures(draft).forEach((fixture) => {
    const day = Number(fixture.day) || 1;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(fixture);
  });
  draft.days = [...byDay.keys()]
    .sort((a, b) => a - b)
    .map((day) => {
      const matches = byDay.get(day);
      return {
        day,
        date: matches.find((m) => m.date)?.date || null,
        matches,
      };
    });
  draft.total_matches = allFixtures(draft).length;
  return draft;
};

const addMinutes = (time, minutes) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  if (!match) return '';
  const total = Number(match[1]) * 60 + Number(match[2]) + minutes;
  if (total < 0 || total >= 24 * 60) return '';
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const dateForDay = (schedule, day) => {
  const existing = (schedule.days || []).find((d) => d.day === day);
  if (existing?.date) return existing.date;
  const startDate = schedule.conditions?.start_date;
  if (!startDate) return '';
  const date = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + day - 1);
  return date.toISOString().slice(0, 10);
};

/**
 * Patch one fixture. Changing the day moves the fixture to that day
 * (appended after its existing fixtures) and aligns its date with the
 * target day. Changing the start time keeps the match length by
 * shifting the end time by the configured duration.
 */
export function updateFixture(schedule, key, patch) {
  const draft = clone(schedule);
  const fixture = allFixtures(draft).find((m) => m._key === key);
  if (!fixture) return draft;
  const duration = Number(draft.conditions?.match_duration_minutes) || 90;
  Object.assign(fixture, patch);
  if (patch.day !== undefined) {
    fixture.day = Number(patch.day) || 1;
    fixture.date = dateForDay(schedule, fixture.day) || fixture.date;
    // Move to the end of the target day's list.
    draft.days.forEach((day) => {
      day.matches = day.matches.filter((m) => m._key !== key);
    });
    const target = draft.days.find((d) => d.day === fixture.day);
    if (target) target.matches.push(fixture);
    else draft.days.push({ day: fixture.day, date: fixture.date || null, matches: [fixture] });
  }
  if (patch.start_time !== undefined && patch.end_time === undefined) {
    fixture.end_time = patch.start_time ? addMinutes(patch.start_time, duration) : '';
  }
  return regroup(draft);
}

/** Append a blank fixture on the last day (day 1 when empty). */
export function addFixture(schedule) {
  const draft = clone(schedule);
  const fixtures = allFixtures(draft);
  const last = fixtures[fixtures.length - 1];
  const day = last ? Number(last.day) || 1 : 1;
  const fixture = {
    _key: nextKey(),
    match: fixtures.length + 1,
    day,
    date: dateForDay(draft, day),
    group: draft.conditions?.groups?.[0]?.name || last?.group || '',
    team_a: '',
    team_b: '',
    stage: 'group',
    overs: draft.conditions?.overs || last?.overs || 12,
    start_time: '',
    end_time: '',
    venue: last?.venue || '',
  };
  const target = draft.days.find((d) => d.day === day);
  if (target) target.matches.push(fixture);
  else draft.days.push({ day, date: fixture.date || null, matches: [fixture] });
  return regroup(draft);
}

export function removeFixture(schedule, key) {
  const draft = clone(schedule);
  draft.days.forEach((day) => {
    day.matches = day.matches.filter((m) => m._key !== key);
  });
  return regroup(draft);
}

/** Structural mistakes the organiser must fix before saving. */
export function validateEditedSchedule(schedule) {
  const errors = [];
  const fixtures = allFixtures(schedule);
  if (!fixtures.length) errors.push('The schedule needs at least one fixture.');
  fixtures.forEach((fixture, index) => {
    const label = `Fixture ${index + 1}`;
    if (!Number(fixture.day) || Number(fixture.day) < 1) {
      errors.push(`${label} needs a day number of 1 or more.`);
    }
    if (!fixture.group?.trim()) errors.push(`${label} needs a group.`);
    if (!fixture.team_a?.trim() || !fixture.team_b?.trim()) {
      errors.push(`${label} needs both teams.`);
    } else if (fixture.team_a.trim().toLowerCase() === fixture.team_b.trim().toLowerCase()) {
      errors.push(`${label}: ${fixture.team_a.trim()} cannot play itself.`);
    }
    if (fixture.start_time && fixture.end_time && fixture.end_time <= fixture.start_time) {
      errors.push(`${label} ends at or before it starts.`);
    }
  });
  return errors;
}

/** Save-ready schedule: keys stripped, fixtures renumbered 1..N. */
export function normalizeEditedSchedule(schedule) {
  const draft = regroup(clone(schedule));
  let position = 0;
  draft.days.forEach((day) => {
    day.matches = day.matches.map((fixture) => {
      const { _key, ...rest } = fixture;
      position += 1;
      return {
        ...rest,
        match: position,
        day: day.day,
        date: rest.date || day.date || null,
        group: (rest.group || '').trim(),
        team_a: (rest.team_a || '').trim(),
        team_b: (rest.team_b || '').trim(),
        stage: rest.stage || 'group',
        overs: Number(rest.overs) || draft.conditions?.overs || 12,
        start_time: rest.start_time || null,
        end_time: rest.end_time || null,
        venue: (rest.venue || '').trim() || null,
      };
    });
  });
  draft.total_matches = position;
  return draft;
}
