import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import OfficialAccessPanel from './OfficialAccessPanel';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

global.IS_REACT_ACT_ENVIRONMENT = true;

const MATCH = {
  id: 'm1',
  match_number: 1,
  team_a: 'Pitavo',
  team_b: 'Figleaves',
  officials: { umpire1: 'Ravi', scorer: null },
};

let container;
let root;

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const flush = async () => {
  await act(async () => {});
};

test('shows assigned officials, generate reveals link + PIN once', async () => {
  axios.get.mockResolvedValue({ data: { grants: [] } });
  axios.post.mockResolvedValue({
    data: { token: 'tok123', pin: '482910', grant: { role: 'umpire1', state: 'active' } },
  });
  await act(async () => {
    root.render(
      <OfficialAccessPanel eventId="e1" match={MATCH} headers={() => ({})} />
    );
  });
  await flush();
  expect(container.textContent).toContain('Umpire 1');
  expect(container.textContent).toContain('Ravi');
  expect(container.textContent).toContain('No access link yet');
  // Unassigned role cannot generate.
  expect(container.textContent).toContain('Assign a name first');

  const generate = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Generate link + PIN')
  );
  await act(async () => {
    generate.click();
  });
  await flush();
  expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining('/events/e1/matches/m1/official-access'),
    { role: 'umpire1' },
    expect.anything()
  );
  expect(container.textContent).toContain('/official/tok123');
  expect(container.textContent).toContain('482910');
  expect(container.textContent).toContain('Shown once');
  expect(container.textContent).toContain('Copy share message');
});

test('active grant offers regenerate and revoke', async () => {
  axios.get.mockResolvedValue({
    data: {
      grants: [
        {
          role: 'umpire1',
          state: 'active',
          official_name: 'Ravi',
          created_at: '2026-12-20T10:00:00Z',
          last_used_at: null,
        },
      ],
    },
  });
  axios.delete.mockResolvedValue({ data: { revoked: 1 } });
  window.confirm = jest.fn(() => true);
  await act(async () => {
    root.render(
      <OfficialAccessPanel eventId="e1" match={MATCH} headers={() => ({})} />
    );
  });
  await flush();
  expect(container.textContent).toContain('Link active');
  expect(container.textContent).toContain('Regenerate');
  const revoke = container.querySelector('[aria-label="Revoke Umpire 1 access"]');
  expect(revoke).not.toBeNull();
  await act(async () => {
    revoke.click();
  });
  await flush();
  expect(axios.delete).toHaveBeenCalledWith(
    expect.stringContaining('/official-access/umpire1'),
    expect.anything()
  );
});
