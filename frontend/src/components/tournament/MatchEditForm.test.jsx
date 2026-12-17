import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MatchEditForm from './MatchEditForm';

// No @testing-library in this repo: render with ReactDOMClient in
// jsdom and drive the controlled inputs directly (same pattern as
// ScheduleFixtureEditor.test.jsx).
global.IS_REACT_ACT_ENVIRONMENT = true;

const MATCH = {
  id: 'm5',
  match_number: 5,
  date: '2027-01-11',
  start_time: '11:00',
  venue: 'Salem SRP Ground',
  team_a: 'Pitavo',
  team_b: 'Figleaves',
  // Old-shape record: no commentator/streaming/photographer keys.
  officials: { umpire1: 'Ump One', umpire2: null, scorer: 'Scorer One' },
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

const renderForm = (props = {}) => {
  const onSave = props.onSave || jest.fn();
  const onCancel = props.onCancel || jest.fn();
  act(() => {
    root.render(
      <MatchEditForm
        match={props.match || MATCH}
        onSave={onSave}
        onCancel={onCancel}
        saving={false}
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

describe('MatchEditForm officials assignment', () => {
  it('renders all six official roles, new ones blank on an old-shape record', () => {
    renderForm();
    expect(field('Umpire 1').value).toBe('Ump One');
    expect(field('Umpire 2').value).toBe('');
    expect(field('Scorer').value).toBe('Scorer One');
    expect(field('Commentator').value).toBe('');
    expect(field('Live streaming').value).toBe('');
    expect(field('Photographer').value).toBe('');
  });

  it('saves commentator, streaming operator and photographer by name', async () => {
    const { onSave } = renderForm();
    setValue(field('Commentator'), 'Commentary One');
    setValue(field('Live streaming'), 'Streaming One');
    setValue(field('Photographer'), 'Photo One');

    await act(async () => {
      buttonByText('Save match').dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      );
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const [matchId, patch] = onSave.mock.calls[0];
    expect(matchId).toBe('m5');
    expect(patch.officials).toEqual({
      umpire1: 'Ump One',
      umpire2: null,
      scorer: 'Scorer One',
      commentator: 'Commentary One',
      streaming_operator: 'Streaming One',
      photographer: 'Photo One',
    });
  });
});
