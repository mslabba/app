import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ChecklistProgress,
  MatchCard,
  NotificationLog,
  PointsTable,
  StatusBadge,
  TopPerformers,
} from './TournamentBits';

// react-router-dom v7 does not resolve under this repo's jest setup
// (same virtual mock as AuthPages.test.js).
jest.mock(
  'react-router-dom',
  () => {
    const React = require('react');
    return {
      Link: ({ to, children, ...props }) =>
        React.createElement('a', { href: to, ...props }, children),
    };
  },
  { virtual: true }
);

const MATCH = {
  id: 'm5',
  match_number: 5,
  group: 'Pro',
  stage: 'league',
  day: 2,
  start_time: '11:00',
  venue: 'Salem SRP Ground',
  team_a: 'Pitavo',
  team_b: 'Figleaves',
  status: 'live',
  checklist: Array.from({ length: 16 }, (_, i) => ({
    key: `item-${i}`,
    section: 'Pre-match',
    label: `Item ${i + 1}`,
    done: i < 8,
  })),
};

describe('StatusBadge', () => {
  it('labels live and completed matches', () => {
    expect(renderToStaticMarkup(<StatusBadge status="live" />)).toContain('Live');
    expect(renderToStaticMarkup(<StatusBadge status="completed" />)).toContain('Completed');
    expect(renderToStaticMarkup(<StatusBadge status="toss" />)).toContain('Toss done');
  });
});

describe('ChecklistProgress', () => {
  it('shows x/16 progress', () => {
    const html = renderToStaticMarkup(<ChecklistProgress match={MATCH} />);
    expect(html).toContain('Checklist 8/16');
    expect(html).toContain('50%');
  });

  it('marks a complete checklist', () => {
    const done = { ...MATCH, checklist: MATCH.checklist.map((i) => ({ ...i, done: true })) };
    expect(renderToStaticMarkup(<ChecklistProgress match={done} />)).toContain('16/16 ✓');
  });
});

describe('MatchCard', () => {
  it('shows teams, status, checklist progress and the next-match highlight', () => {
    const html = renderToStaticMarkup(
      <MatchCard match={MATCH} to="/admin/events/e1/matches/m5" highlight />
    );
    expect(html).toContain('Pitavo');
    expect(html).toContain('Figleaves');
    expect(html).toContain('Match 5');
    expect(html).toContain('Next match');
    expect(html).toContain('Checklist 8/16');
    expect(html).toContain('/admin/events/e1/matches/m5');
  });

  it('shows assigned officials incl. commentator, streaming and photographer', () => {
    const html = renderToStaticMarkup(
      <MatchCard
        match={{
          ...MATCH,
          officials: {
            umpire1: 'Ump One',
            scorer: 'Scorer One',
            commentator: 'Commentary One',
            streaming_operator: 'Streaming One',
            photographer: 'Photo One',
          },
        }}
        showOfficials
        showChecklist={false}
      />
    );
    expect(html).toContain('Umpire 1: Ump One');
    expect(html).toContain('Scorer: Scorer One');
    expect(html).toContain('Commentator: Commentary One');
    expect(html).toContain('Live streaming: Streaming One');
    expect(html).toContain('Photographer: Photo One');
    // Unassigned roles render no blank label.
    expect(html).not.toContain('Umpire 2:');
  });

  it('renders no officials line when none are assigned (old-shape record)', () => {
    const html = renderToStaticMarkup(
      <MatchCard match={{ ...MATCH, officials: {} }} showOfficials showChecklist={false} />
    );
    expect(html).not.toContain('Umpire');
    expect(html).not.toContain('Commentator');
    expect(html).not.toContain('Photographer');
  });

  it('shows the result summary on a completed match', () => {
    const html = renderToStaticMarkup(
      <MatchCard
        match={{
          ...MATCH,
          status: 'completed',
          result: { winner: 'Figleaves', margin_text: 'Figleaves won by 6 wickets' },
        }}
      />
    );
    expect(html).toContain('Figleaves won by 6 wickets');
  });
});

describe('PointsTable', () => {
  it('renders P W L T NR Pts NRR per team', () => {
    const html = renderToStaticMarkup(
      <PointsTable
        group={{
          group: 'Pro',
          rows: [
            { team: 'Calbero', played: 2, won: 2, lost: 0, tied: 0, no_result: 0, points: 4, nrr: 0.85 },
            { team: 'Figleaves', played: 2, won: 0, lost: 2, tied: 0, no_result: 0, points: 0, nrr: -0.85 },
          ],
        }}
      />
    );
    expect(html).toContain('Points table · Pro');
    ['P', 'W', 'L', 'T', 'NR', 'Pts', 'NRR'].forEach((h) => expect(html).toContain(`>${h}<`));
    expect(html).toContain('Calbero');
    expect(html).toContain('+0.850');
    expect(html).toContain('-0.850');
  });

  it('explains an empty table', () => {
    const html = renderToStaticMarkup(<PointsTable group={{ group: 'Legend', rows: [] }} />);
    expect(html).toContain('No results yet');
  });
});

describe('NotificationLog', () => {
  it('labels prepared messages as not sent, with recipients', () => {
    const html = renderToStaticMarkup(
      <NotificationLog
        notifications={[
          {
            id: 'n1',
            kind: 'report_reminder',
            match_id: 'm6',
            match_number: 6,
            recipients: ['L1 captain', 'L3 captain'],
            message: 'Report by 13:00, toss 13:10.',
            status: 'gated',
            created_at: '2027-01-11T07:00:00Z',
          },
        ]}
      />
    );
    expect(html).toContain('Prepared — not sent');
    expect(html).toContain('Sending is gated off');
    expect(html).toContain('Not sent (gated)');
    expect(html).toContain('Match 6');
    expect(html).toContain('L1 captain, L3 captain');
    expect(html).toContain('Report by 13:00');
  });
});

describe('TopPerformers', () => {
  it('renders batters, bowlers and man of the match', () => {
    const html = renderToStaticMarkup(
      <TopPerformers
        topPerformers={{
          batters: [{ name: 'Player A', team: 'Calbero', runs: 112 }],
          bowlers: [{ name: 'Player B', team: 'Pelee', wickets: 7 }],
          man_of_match: [{ name: 'Player A', count: 2 }],
        }}
      />
    );
    expect(html).toContain('Top batters');
    expect(html).toContain('Player A');
    expect(html).toContain('112');
    expect(html).toContain('Top bowlers');
    expect(html).toContain('Man of the match');
  });
});
