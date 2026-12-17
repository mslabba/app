import {
  addFixture,
  editableSchedule,
  normalizeEditedSchedule,
  removeFixture,
  updateFixture,
  validateEditedSchedule,
} from './scheduleEditing';

const SCHEDULE = {
  conditions: {
    groups: [
      { name: 'Pro', teams: ['Pro A', 'Pro B', 'Pro C', 'Pro D'] },
      { name: 'Legend', teams: ['Legend A', 'Legend B'] },
    ],
    finals_per_group: true,
    matches_per_day: 4,
    overs: 12,
    start_date: '2027-01-10',
    days: 4,
    day_start_time: '09:00',
    day_end_time: '18:00',
    match_duration_minutes: 90,
    min_rest_minutes: 30,
    avoid_consecutive_matches: true,
  },
  days: [
    {
      day: 1,
      date: '2027-01-10',
      matches: [
        { match: 1, day: 1, date: '2027-01-10', group: 'Pro', team_a: 'Pro A', team_b: 'Pro B', stage: 'group', overs: 12, start_time: '09:00', end_time: '10:30' },
        { match: 2, day: 1, date: '2027-01-10', group: 'Pro', team_a: 'Pro C', team_b: 'Pro D', stage: 'group', overs: 12, start_time: '11:00', end_time: '12:30' },
      ],
    },
    {
      day: 2,
      date: '2027-01-11',
      matches: [
        { match: 3, day: 2, date: '2027-01-11', group: 'Pro', team_a: 'Winner of Pro', team_b: 'Runner-up of Pro', stage: 'final', overs: 12, start_time: '09:00', end_time: '10:30' },
      ],
    },
  ],
  total_matches: 3,
};

const fixtures = (schedule) => schedule.days.flatMap((d) => d.matches);

describe('schedule editing helpers', () => {
  it('drafts without mutating the original schedule', () => {
    const draft = editableSchedule(SCHEDULE);
    const key = fixtures(draft)[0]._key;
    const changed = updateFixture(draft, key, { team_a: 'Changed', venue: 'SRP Ground' });
    expect(fixtures(changed)[0].team_a).toBe('Changed');
    expect(fixtures(SCHEDULE)[0].team_a).toBe('Pro A');
    expect(fixtures(draft)[0].team_a).toBe('Pro A');
  });

  it('moving a fixture to another day aligns its date and regroups', () => {
    const draft = editableSchedule(SCHEDULE);
    const final = fixtures(draft)[2];
    const moved = updateFixture(draft, final._key, { day: 4 });
    expect(moved.days.map((d) => d.day)).toEqual([1, 4]);
    const movedFinal = fixtures(moved).find((m) => m.stage === 'final');
    expect(movedFinal.day).toBe(4);
    expect(movedFinal.date).toBe('2027-01-13');
  });

  it('changing the start time shifts the end time by the match duration', () => {
    const draft = editableSchedule(SCHEDULE);
    const key = fixtures(draft)[0]._key;
    const changed = updateFixture(draft, key, { start_time: '14:00' });
    expect(fixtures(changed)[0].end_time).toBe('15:30');
  });

  it('adds and removes fixtures', () => {
    const draft = editableSchedule(SCHEDULE);
    const added = addFixture(draft);
    expect(fixtures(added)).toHaveLength(4);
    expect(fixtures(added)[3].day).toBe(2);
    const removed = removeFixture(added, fixtures(added)[0]._key);
    expect(fixtures(removed)).toHaveLength(3);
    expect(fixtures(removed)[0].team_a).toBe('Pro C');
  });

  it('normalizes for saving: keys stripped, renumbered, blanks nulled', () => {
    const draft = editableSchedule(SCHEDULE);
    const changed = updateFixture(draft, fixtures(draft)[0]._key, { venue: '  SRP Ground  ' });
    const normalized = normalizeEditedSchedule(removeFixture(changed, fixtures(changed)[1]._key));
    expect(normalized.total_matches).toBe(2);
    expect(fixtures(normalized).map((m) => m.match)).toEqual([1, 2]);
    expect(fixtures(normalized)[0].venue).toBe('SRP Ground');
    expect(fixtures(normalized)[1].venue).toBeNull();
    expect(fixtures(normalized).every((m) => !('_key' in m))).toBe(true);
  });

  it('flags structural mistakes before saving', () => {
    const draft = editableSchedule(SCHEDULE);
    const key = fixtures(draft)[0]._key;
    const selfPlay = updateFixture(draft, key, { team_b: 'pro a' });
    expect(validateEditedSchedule(selfPlay).join(' ')).toMatch(/cannot play itself/);
    const blank = updateFixture(draft, key, { team_a: ' ' });
    expect(validateEditedSchedule(blank).join(' ')).toMatch(/needs both teams/);
    expect(validateEditedSchedule(draft)).toEqual([]);
  });
});
