import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import HighestSoldPlayers from './HighestSoldPlayers';
import { generateHighestSoldPlayersPDF } from '@/utils/pdfGenerator';

jest.mock('@/utils/pdfGenerator', () => ({
  generateHighestSoldPlayersPDF: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const teams = [
  { id: 'figleaves', name: 'Figleaves', logo_url: 'figleaves.png', color: '#e11d2e' },
  { id: 'pitavo', name: 'Pitavo', color: '#2563eb' },
];
const categories = [{ id: 'icon', name: 'Icon' }];
const event = { name: 'KGRA League', date: '2026-12-10' };
const players = Array.from({ length: 12 }, (_, index) => ({
  id: `p${index + 1}`,
  name: `Player ${index + 1}`,
  status: 'sold',
  category_id: 'icon',
  position: 'All-rounder',
  photo_url: index === 0 ? 'player-1.jpg' : null,
  base_price: 50000,
  sold_price: 200000 - index * 10000,
  sold_to_team_id: index % 2 ? 'pitavo' : 'figleaves',
}));

let container;
let root;

beforeEach(() => {
  jest.clearAllMocks();
  generateHighestSoldPlayersPDF.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = async () => {
  await act(async () => {
    root.render(
      <HighestSoldPlayers
        players={players}
        teams={teams}
        categories={categories}
        event={event}
      />
    );
  });
};

const buttonByText = (text) =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent.trim() === text
  );

test('shows Top 10 by default with photo, final price and team, then expands', async () => {
  await render();

  expect(container.textContent).toContain('Highest Sold Players');
  expect(container.textContent).toContain('Showing 10 of 12 sold');
  expect(container.querySelectorAll('ol > li')).toHaveLength(10);
  expect(container.textContent).toContain('Player 1');
  expect(container.textContent).toContain('₹2,00,000');
  expect(container.textContent).toContain('Figleaves');
  expect(container.textContent).toContain('Gold');
  expect(container.querySelector('img[alt="Player 1 photo"]')).not.toBeNull();
  expect(container.textContent).not.toContain('Player 11');

  await act(async () => {
    buttonByText('Top 20').click();
  });
  expect(container.querySelectorAll('ol > li')).toHaveLength(12);
  expect(container.textContent).toContain('Player 12');

  await act(async () => {
    buttonByText('All sold').click();
  });
  expect(buttonByText('All sold').getAttribute('aria-pressed')).toBe('true');
  expect(container.querySelectorAll('ol > li')).toHaveLength(12);
});

test('exports the currently selected limit as PDF', async () => {
  await render();

  await act(async () => {
    buttonByText('Top 20').click();
  });
  await act(async () => {
    buttonByText('Export PDF').click();
  });

  expect(generateHighestSoldPlayersPDF).toHaveBeenCalledWith(
    players,
    teams,
    categories,
    event,
    '20'
  );
});

test('shows an empty state and disables export when nobody is sold', async () => {
  await act(async () => {
    root.render(
      <HighestSoldPlayers
        players={[{ id: 'u1', name: 'Unsold', status: 'unsold', sold_price: 1000 }]}
        teams={teams}
        categories={categories}
        event={event}
      />
    );
  });

  expect(container.textContent).toContain('No players sold yet');
  expect(buttonByText('Export PDF').disabled).toBe(true);
});
