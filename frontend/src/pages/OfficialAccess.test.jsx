import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import OfficialAccess from './OfficialAccess';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
}));
jest.mock('react-router-dom', () => {
  const React = require('react');
  return {
    useParams: () => ({ token: 'tok123' }),
    Link: ({ children }) => React.createElement('a', null, children),
  };
}, { virtual: true });
jest.mock('@/components/tournament/MatchConduct', () => {
  const React = require('react');
  return () => React.createElement('div', null, 'Scoped match view');
});

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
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

const setPin = (value) => {
  const input = container.querySelector('[aria-label="PIN"]');
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  ).set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

test('PIN screen shows official and fixture; wrong PIN refused', async () => {
  axios.get.mockResolvedValue({
    data: {
      official_name: 'Ravi',
      role_label: 'Umpire 1',
      match: { match_number: 1, group: 'Pro', team_a: 'Pitavo', team_b: 'Figleaves' },
    },
  });
  axios.post.mockRejectedValue({
    response: { data: { detail: 'Wrong PIN — check and try again' } },
  });
  await act(async () => {
    root.render(<OfficialAccess />);
  });
  await flush();
  expect(container.textContent).toContain('Ravi · Umpire 1');
  expect(container.textContent).toContain('Pitavo vs Figleaves');

  setPin('000000');
  const button = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Open my match')
  );
  await act(async () => {
    button.click();
  });
  await flush();
  expect(container.textContent).toContain('Wrong PIN');
  expect(container.textContent).not.toContain('Scoped match view');
});

test('correct PIN opens the scoped match view', async () => {
  axios.get.mockImplementation((url) => {
    if (url.endsWith('/match')) {
      return Promise.resolve({
        data: { actor: { label: 'Ravi — Umpire 1' }, match: { id: 'm1' } },
      });
    }
    return Promise.resolve({
      data: {
        official_name: 'Ravi',
        role_label: 'Umpire 1',
        match: { match_number: 1, team_a: 'Pitavo', team_b: 'Figleaves' },
      },
    });
  });
  axios.post.mockResolvedValue({
    data: { session_token: 'sess1', actor: { label: 'Ravi — Umpire 1' } },
  });
  await act(async () => {
    root.render(<OfficialAccess />);
  });
  await flush();
  setPin('482910');
  const button = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Open my match')
  );
  await act(async () => {
    button.click();
  });
  await flush();
  expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining('/official-access/tok123/verify'),
    { pin: '482910' }
  );
  expect(container.textContent).toContain('Scoped match view');
});

test('revoked link shows plain message, no PIN screen', async () => {
  axios.get.mockRejectedValue({
    response: {
      status: 410,
      data: { detail: 'This official link has expired or been revoked — ask the organiser for a new one' },
    },
  });
  await act(async () => {
    root.render(<OfficialAccess />);
  });
  await flush();
  expect(container.textContent).toContain('expired or been revoked');
  expect(container.querySelector('[aria-label="PIN"]')).toBeNull();
});
