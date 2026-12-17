import {
  applyParseToResultForm,
  buildResultPayload,
  canCloseMatch,
  checklistProgress,
  closeMatchState,
  emptyResultForm,
  formatNrr,
  formatPointsRow,
  groupChecklistBySection,
  groupMatchesByDay,
  isValidOvers,
  nextMatch,
  buildOfficialsPayload,
  normalizeTopPerformers,
  officialsFormFromMatch,
  officialsSummary,
  oversError,
  parseOvers,
  resultFormFromMatch,
  resultSummary,
  statusLabel,
  todaysMatches,
  tossSummary,
  validateResultForm,
  xiLockState,
} from './tournament';

const MATCH = {
  id: 'm5',
  match_number: 5,
  group: 'Pro',
  stage: 'league',
  day: 2,
  date: '2027-01-11',
  start_time: '11:00',
  venue: 'Salem SRP Ground',
  team_a: 'Pitavo',
  team_b: 'Figleaves',
  overs: 12,
  status: 'live',
  toss: { winner: 'Figleaves', decision: 'bowl', recorded_by: 'R. Kumar' },
  checklist: [
    { key: 'pitch', section: 'Pre-match', label: 'Pitch ready', done: true, ticked_by: 'R. Kumar' },
    { key: 'toss', section: 'Pre-match', label: 'Toss recorded', done: true },
    { key: 'delay', section: 'During', label: 'Delay log', done: true },
    { key: 'result', section: 'Post-match', label: 'Result entered', done: false },
    { key: 'signoff', section: 'Post-match', label: 'Scorecard signed off', done: false },
  ],
};

describe('status labels', () => {
  it('labels every contract status', () => {
    expect(statusLabel('scheduled')).toBe('Scheduled');
    expect(statusLabel('toss')).toBe('Toss done');
    expect(statusLabel('live')).toBe('Live');
    expect(statusLabel('completed')).toBe('Completed');
    expect(statusLabel('abandoned')).toBe('Abandoned');
  });
});

describe('checklist progress and closure gating', () => {
  it('counts done/total/remaining', () => {
    expect(checklistProgress(MATCH)).toEqual({
      done: 3,
      total: 5,
      remaining: 2,
      percent: 60,
      label: '3/5',
      complete: false,
    });
  });

  it('refuses to close until every item is ticked, naming the remainder', () => {
    expect(canCloseMatch(MATCH)).toBe(false);
    expect(closeMatchState(MATCH).message).toBe('Close match · 2 items remaining');
  });

  it('allows closing at full completion', () => {
    const done = {
      ...MATCH,
      checklist: MATCH.checklist.map((i) => ({ ...i, done: true })),
    };
    expect(checklistProgress(done).label).toBe('5/5');
    expect(canCloseMatch(done)).toBe(true);
    expect(closeMatchState(done).message).toBe('Close match');
  });

  it('does not offer closing an already-closed or checklist-less match', () => {
    const closed = {
      ...MATCH,
      closed_at: '2027-01-11T15:00:00Z',
      checklist: MATCH.checklist.map((i) => ({ ...i, done: true })),
    };
    expect(canCloseMatch(closed)).toBe(false);
    expect(canCloseMatch({ ...MATCH, checklist: [] })).toBe(false);
    expect(canCloseMatch(null)).toBe(false);
  });

  it('groups items by section in order', () => {
    const groups = groupChecklistBySection(MATCH.checklist);
    expect(groups.map((g) => g.section)).toEqual(['Pre-match', 'During', 'Post-match']);
    expect(groups[0].items).toHaveLength(2);
  });
});

describe('overs in cricket notation', () => {
  it('parses 11.3 as 11 overs, 3 balls', () => {
    expect(parseOvers('11.3')).toEqual({ overs: 11, balls: 3, totalBalls: 69 });
    expect(parseOvers(12)).toEqual({ overs: 12, balls: 0, totalBalls: 72 });
    expect(parseOvers('0.5')).toEqual({ overs: 0, balls: 5, totalBalls: 5 });
  });

  it('rejects a balls digit above 5', () => {
    expect(isValidOvers('11.6')).toBe(false);
    expect(parseOvers('11.9')).toBeNull();
    expect(oversError('11.6', 12)).toMatch(/balls digit 0–5/);
  });

  it('rejects junk and overs beyond the match length', () => {
    expect(isValidOvers('')).toBe(false);
    expect(isValidOvers('eleven')).toBe(false);
    expect(isValidOvers('11.30')).toBe(false);
    expect(oversError('12.1', 12)).toMatch(/cannot exceed 12/);
    expect(oversError('11.5', 12)).toBeNull();
    expect(oversError('', 12)).toMatch(/required/);
  });
});

describe('match grouping and match-day selection', () => {
  const matches = [
    { id: 'm3', match_number: 3, day: 1, date: '2027-01-10', start_time: '15:00', status: 'completed' },
    { id: 'm1', match_number: 1, day: 1, date: '2027-01-10', start_time: '10:00', status: 'completed' },
    { id: 'm5', match_number: 5, day: 2, date: '2027-01-11', start_time: '11:00', status: 'live' },
    { id: 'm6', match_number: 6, day: 2, date: '2027-01-11', start_time: '13:30', status: 'scheduled' },
  ];

  it('groups by day in match order', () => {
    const groups = groupMatchesByDay(matches);
    expect(groups.map((g) => g.day)).toEqual([1, 2]);
    expect(groups[0].matches.map((m) => m.match_number)).toEqual([1, 3]);
  });

  it("shows only today's matches when dates exist", () => {
    const view = todaysMatches(matches, '2027-01-11');
    expect(view.isToday).toBe(true);
    expect(view.matches.map((m) => m.match_number)).toEqual([5, 6]);
  });

  it('falls back to all matches grouped by day when today has none', () => {
    const view = todaysMatches(matches, '2027-02-01');
    expect(view.isToday).toBe(false);
    expect(view.groups).toHaveLength(2);
    expect(view.matches).toHaveLength(4);
  });

  it('falls back to grouped-by-day when matches have no dates at all', () => {
    const undated = matches.map((m) => ({ ...m, date: null }));
    const view = todaysMatches(undated, '2027-01-11');
    expect(view.isToday).toBe(false);
    expect(view.groups.map((g) => g.label)).toEqual(['Day 1', 'Day 2']);
  });

  it('highlights the live match as next, else the next unplayed', () => {
    expect(nextMatch(matches).id).toBe('m5');
    const noLive = matches.map((m) => (m.id === 'm5' ? { ...m, status: 'completed' } : m));
    expect(nextMatch(noLive).id).toBe('m6');
    const allDone = matches.map((m) => ({ ...m, status: 'completed' }));
    expect(nextMatch(allDone)).toBeNull();
  });
});

describe('summaries', () => {
  it('summarises the toss', () => {
    expect(tossSummary(MATCH)).toBe(
      'Figleaves won the toss and chose to bowl first · R. Kumar'
    );
    expect(tossSummary({ toss: null })).toBe('');
  });

  it('prefers the backend margin text for the result summary', () => {
    expect(
      resultSummary({
        status: 'completed',
        result: { winner: 'Calbero', margin_text: 'Calbero won by 18 runs' },
      })
    ).toBe('Calbero won by 18 runs');
    expect(resultSummary({ status: 'abandoned' })).toBe('Abandoned');
    expect(
      resultSummary({
        status: 'live',
        innings: [{ team: 'Pitavo', runs: 124, wickets: 7, overs: 12 }],
      })
    ).toBe('Pitavo 124/7 (12 ov)');
  });
});

describe('points table formatting', () => {
  it('formats NRR with sign and three decimals', () => {
    expect(formatNrr(0.85)).toBe('+0.850');
    expect(formatNrr(-0.32)).toBe('-0.320');
    expect(formatNrr(0)).toBe('0.000');
    expect(formatNrr(null)).toBe('—');
  });

  it('formats a full row', () => {
    expect(
      formatPointsRow(
        { team: 'Calbero', played: 2, won: 2, lost: 0, tied: 0, no_result: 0, points: 4, nrr: 0.85 },
        1
      )
    ).toEqual({
      position: 1,
      team: 'Calbero',
      played: 2,
      won: 2,
      lost: 0,
      tied: 0,
      noResult: 0,
      points: 4,
      nrr: '+0.850',
    });
  });
});

describe('playing XI lock rules', () => {
  it('locks at exactly 11', () => {
    expect(xiLockState(11, 13)).toEqual({
      canLock: true,
      warning: null,
      message: 'Lock playing XI',
    });
  });

  it('refuses fewer than 11 from a full squad', () => {
    const state = xiLockState(9, 13);
    expect(state.canLock).toBe(false);
    expect(state.message).toBe('Select 2 more to lock XI');
  });

  it('allows fewer only when the whole squad is smaller, with a warning', () => {
    const state = xiLockState(9, 9);
    expect(state.canLock).toBe(true);
    expect(state.warning).toMatch(/only 9 players/);
    expect(xiLockState(8, 9).canLock).toBe(false);
  });

  it('refuses more than 11', () => {
    expect(xiLockState(12, 13).canLock).toBe(false);
  });
});

describe('result form', () => {
  it('starts empty with both teams', () => {
    const form = emptyResultForm(MATCH);
    expect(form.innings.map((i) => i.team)).toEqual(['Pitavo', 'Figleaves']);
    expect(validateResultForm(form, MATCH).length).toBeGreaterThan(0);
  });

  it('validates runs, wickets and overs per innings', () => {
    const form = emptyResultForm(MATCH);
    form.innings = [
      { team: 'Pitavo', runs: 124, wickets: 7, overs: '12' },
      { team: 'Figleaves', runs: 125, wickets: 11, overs: '11.6' },
    ];
    const errors = validateResultForm(form, MATCH);
    expect(errors).toContain('Figleaves: wickets must be between 0 and 10');
    expect(errors.some((e) => e.includes('balls digit 0–5'))).toBe(true);
  });

  it('accepts a complete result and builds the contract payload', () => {
    const form = emptyResultForm(MATCH);
    form.innings = [
      { team: 'Pitavo', runs: '124', wickets: '7', overs: '12' },
      { team: 'Figleaves', runs: '125', wickets: '4', overs: '11.3' },
    ];
    form.man_of_match = '  Sample Player ';
    expect(validateResultForm(form, MATCH)).toEqual([]);
    expect(buildResultPayload(form)).toEqual({
      innings: [
        { team: 'Pitavo', runs: 124, wickets: 7, overs: 12 },
        { team: 'Figleaves', runs: 125, wickets: 4, overs: 11.3 },
      ],
      man_of_match: 'Sample Player',
    });
  });

  it('rebuilds the form from a saved match', () => {
    const form = resultFormFromMatch({
      ...MATCH,
      innings: [
        { team: 'Figleaves', runs: 125, wickets: 4, overs: 11.3 },
        { team: 'Pitavo', runs: 124, wickets: 7, overs: 12 },
      ],
      man_of_match: 'Sample Player',
    });
    expect(form.innings[0]).toEqual({ team: 'Pitavo', runs: 124, wickets: 7, overs: 12 });
    expect(form.innings[1].runs).toBe(125);
    expect(form.man_of_match).toBe('Sample Player');
  });
});

describe('CricHeroes photo parse pre-fill (never auto-saves)', () => {
  it('pre-fills the whole form from a full parse', () => {
    const form = emptyResultForm(MATCH);
    const { form: filled, notes, photoUrl, filledFields } = applyParseToResultForm(form, {
      parsed: {
        team_a: 'Pitavo',
        team_b: 'Figleaves',
        innings: [
          { team: 'Pitavo', runs: 124, wickets: 7, overs: 12 },
          { team: 'Figleaves', runs: 125, wickets: 4, overs: 11.3 },
        ],
        winner: 'Figleaves',
        margin_text: 'Figleaves won by 6 wickets',
        man_of_match: 'Sample Player',
        toss: { winner: 'Figleaves', decision: 'bowl' },
      },
      photo_url: 'https://example.test/result.jpg',
      notes: ['Read from CricHeroes summary'],
    });
    expect(filled.innings).toEqual([
      { team: 'Pitavo', runs: 124, wickets: 7, overs: 12 },
      { team: 'Figleaves', runs: 125, wickets: 4, overs: 11.3 },
    ]);
    expect(filled.man_of_match).toBe('Sample Player');
    expect(filled.parsedWinner).toBe('Figleaves');
    expect(filled.parsedMargin).toBe('Figleaves won by 6 wickets');
    expect(filled.result_photo_url).toBe('https://example.test/result.jpg');
    expect(photoUrl).toBe('https://example.test/result.jpg');
    expect(notes).toEqual(['Read from CricHeroes summary']);
    expect(filledFields).toContain('innings[1].overs');
    // The original form is untouched — nothing was saved anywhere.
    expect(form.innings[0].runs).toBe('');
    expect(validateResultForm(filled, MATCH)).toEqual([]);
    expect(buildResultPayload(filled).result_photo_url).toBe(
      'https://example.test/result.jpg'
    );
  });

  it('matches parsed innings to teams by name, not just order', () => {
    const { form: filled } = applyParseToResultForm(emptyResultForm(MATCH), {
      parsed: {
        innings: [
          { team: 'figleaves', runs: 125, wickets: 4, overs: 11.3 },
          { team: 'Pitavo', runs: 124, wickets: 7, overs: 12 },
        ],
      },
      photo_url: '',
      notes: [],
    });
    expect(filled.innings[0].runs).toBe(124);
    expect(filled.innings[1].runs).toBe(125);
  });

  it('keeps whatever a partial parse extracted and leaves the rest manual', () => {
    const { form: filled, notes } = applyParseToResultForm(emptyResultForm(MATCH), {
      parsed: {
        innings: [{ team: 'Pitavo', runs: 124, wickets: null, overs: null }],
        winner: null,
        man_of_match: null,
      },
      photo_url: 'https://example.test/partial.jpg',
      notes: ['Second innings not readable'],
    });
    expect(filled.innings[0].runs).toBe(124);
    expect(filled.innings[0].wickets).toBe('');
    expect(filled.innings[1].runs).toBe('');
    expect(filled.result_photo_url).toBe('https://example.test/partial.jpg');
    expect(notes).toEqual(['Second innings not readable']);
    expect(validateResultForm(filled, MATCH).length).toBeGreaterThan(0);
  });

  it('falls back cleanly to the manual form when the parse failed', () => {
    const form = emptyResultForm(MATCH);
    form.innings[0].runs = '50';
    [null, undefined, {}, { parsed: null, notes: ['Could not read photo'] }].forEach(
      (response) => {
        const { form: next } = applyParseToResultForm(form, response);
        expect(next.innings[0].runs).toBe('50');
        expect(next.innings[1].runs).toBe('');
      }
    );
  });
});

describe('top performers normalisation', () => {
  it('handles object, string and missing shapes', () => {
    const tp = normalizeTopPerformers({
      batters: [{ name: 'A', team: 'Calbero', runs: 112 }],
      bowlers: [{ player: 'B', team_name: 'Pelee', wickets: 7 }],
      man_of_match: [{ name: 'A', count: 2 }],
    });
    expect(tp.batters).toEqual([{ name: 'A', team: 'Calbero', value: 112 }]);
    expect(tp.bowlers).toEqual([{ name: 'B', team: 'Pelee', value: 7 }]);
    expect(tp.manOfMatch).toEqual([{ name: 'A', team: '', value: 2 }]);
    expect(normalizeTopPerformers(null)).toEqual({ batters: [], bowlers: [], manOfMatch: [] });
  });
});

describe('officials assignment', () => {
  const officials = {
    umpire1: 'Ump One',
    umpire2: 'Ump Two',
    scorer: 'Scorer One',
    commentator: 'Commentary One',
    streaming_operator: 'Streaming One',
    photographer: 'Photo One',
  };

  it('summarises every assigned role, skipping unassigned ones', () => {
    expect(officialsSummary({ officials })).toBe(
      'Umpire 1: Ump One · Umpire 2: Ump Two · Scorer: Scorer One · ' +
        'Commentator: Commentary One · Live streaming: Streaming One · ' +
        'Photographer: Photo One'
    );
    expect(officialsSummary({ officials: { umpire1: 'Ump One' } })).toBe(
      'Umpire 1: Ump One'
    );
    expect(officialsSummary({ officials: {} })).toBe('');
    expect(officialsSummary({})).toBe('');
    expect(officialsSummary(null)).toBe('');
  });

  it('treats old-shape records (no new role keys) as unassigned', () => {
    const old = { officials: { umpire1: 'Old Ump', umpire2: null, scorer: 'Old Scorer' } };
    expect(officialsSummary(old)).toBe('Umpire 1: Old Ump · Scorer: Old Scorer');
    expect(officialsFormFromMatch(old)).toEqual({
      umpire1: 'Old Ump',
      umpire2: '',
      scorer: 'Old Scorer',
      commentator: '',
      streaming_operator: '',
      photographer: '',
    });
  });

  it('builds the save payload, trimming names and clearing blanks', () => {
    expect(
      buildOfficialsPayload({
        umpire1: '  Ump One ',
        umpire2: '',
        scorer: 'Scorer One',
        commentator: 'Commentary One',
        streaming_operator: 'Streaming One',
        photographer: '   ',
      })
    ).toEqual({
      umpire1: 'Ump One',
      umpire2: null,
      scorer: 'Scorer One',
      commentator: 'Commentary One',
      streaming_operator: 'Streaming One',
      photographer: null,
    });
  });
});
