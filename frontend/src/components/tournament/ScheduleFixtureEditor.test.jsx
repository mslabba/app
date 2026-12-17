import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ScheduleFixtureEditor from './ScheduleFixtureEditor';

// No @testing-library in this repo: render with ReactDOMClient in
// jsdom and drive the controlled inputs directly.
global.IS_REACT_ACT_ENVIRONMENT = true;

const SCHEDULE = {
  conditions: {
    groups: [{ name: 'Pro', teams: ['Pro A', 'Pro B', 'Pro C', 'Pro D'] }],
    finals_per_group: true,
    matches_per_day: 4,
    overs: 12,
    start_date: '2027-01-10',
    days: 2,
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

let container;
let root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const renderEditor = (props = {}) => {
  const onSave = props.onSave || jest.fn().mockResolvedValue(undefined);
  const onCancel = props.onCancel || jest.fn();
  act(() => {
    root.render(
      <ScheduleFixtureEditor
        schedule={SCHEDULE}
        teamNames={['Pitavo', 'Figleaves']}
        onSave={onSave}
        onCancel={onCancel}
      />
    );
  });
  return { onSave, onCancel };
};

const field = (label) => container.querySelector(`[aria-label="${label}"]`);

const setValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  ).set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const buttonByText = (text) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text));

const click = async (button) => {
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

describe('ScheduleFixtureEditor', () => {
  it('renders every fixture field with team picker options incl. placeholders', () => {
    renderEditor();
    expect(field('Fixture 1 day').value).toBe('1');
    expect(field('Fixture 1 date').value).toBe('2027-01-10');
    expect(field('Fixture 1 start time').value).toBe('09:00');
    expect(field('Fixture 3 team A').value).toBe('Winner of Pro');
    const options = [...container.querySelectorAll('#schedule-team-options option')].map(
      (o) => o.value
    );
    expect(options).toEqual(
      expect.arrayContaining(['Pitavo', 'Figleaves', 'Pro A', 'Winner of Pro'])
    );
  });

  it('changes, adds and removes fixtures, then saves the normalised schedule', async () => {
    const { onSave, onCancel } = renderEditor();

    setValue(field('Fixture 1 team A'), 'Pitavo');
    setValue(field('Fixture 1 venue'), 'Salem SRP Ground');
    setValue(field('Fixture 1 start time'), '14:00');
    expect(field('Fixture 1 end time').value).toBe('15:30');

    await click(buttonByText('Add fixture'));
    expect(field('Fixture 4 team A')).not.toBeNull();
    setValue(field('Fixture 4 team A'), 'Winner SF1');
    setValue(field('Fixture 4 team B'), 'Winner SF2');

    await click(field('Remove fixture 2'));
    expect(field('Fixture 4 team A')).toBeNull();

    await click(buttonByText('Save edited schedule'));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    const fixtures = saved.days.flatMap((d) => d.matches);
    expect(saved.total_matches).toBe(3);
    expect(fixtures.map((m) => m.match)).toEqual([1, 2, 3]);
    expect(fixtures[0].team_a).toBe('Pitavo');
    expect(fixtures[0].venue).toBe('Salem SRP Ground');
    expect(fixtures[0].start_time).toBe('14:00');
    expect(fixtures[2].team_a).toBe('Winner SF1');
    expect(fixtures.every((m) => !('_key' in m))).toBe(true);
  });

  it('cancel discards the draft and leaves the schedule untouched', async () => {
    const { onSave, onCancel } = renderEditor();
    setValue(field('Fixture 1 team A'), 'Changed Team');
    await click(buttonByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(SCHEDULE.days[0].matches[0].team_a).toBe('Pro A');
  });

  it('refuses to save a team playing itself', async () => {
    const { onSave } = renderEditor();
    setValue(field('Fixture 1 team B'), 'Pro A');
    await click(buttonByText('Save edited schedule'));
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain('cannot play itself');
  });
});
