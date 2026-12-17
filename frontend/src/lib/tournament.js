/**
 * Tournament conduction helpers (KGRA modules) — pure logic shared by
 * the organiser fixtures board, the official match-day screens and the
 * public tournament page. No fetching here; pages own the API calls.
 *
 * Overs are cricket notation everywhere: 11.3 means 11 overs and
 * 3 balls, so the digit after the point is only ever 0–5.
 */

export const MATCH_STATUSES = ['scheduled', 'toss', 'live', 'completed', 'abandoned'];

const STATUS_LABELS = {
  scheduled: 'Scheduled',
  toss: 'Toss done',
  live: 'Live',
  completed: 'Completed',
  abandoned: 'Abandoned',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status || 'Scheduled';
}

/** Position on the Scheduled -> Toss -> Live -> Completed line (0–3). */
export function statusStepIndex(status) {
  const steps = { scheduled: 0, toss: 1, live: 2, completed: 3, abandoned: 3 };
  return steps[status] ?? 0;
}

export const STATUS_STEPS = ['Scheduled', 'Toss', 'Live', 'Completed'];

/* ------------------------------------------------------------------ */
/* Checklist                                                           */
/* ------------------------------------------------------------------ */

function checklistItems(matchOrChecklist) {
  if (Array.isArray(matchOrChecklist)) return matchOrChecklist;
  return matchOrChecklist?.checklist || [];
}

export function checklistProgress(matchOrChecklist) {
  const items = checklistItems(matchOrChecklist);
  const total = items.length;
  const done = items.filter((i) => i.done).length;
  const remaining = total - done;
  return {
    done,
    total,
    remaining,
    percent: total ? Math.round((done / total) * 100) : 0,
    label: `${done}/${total}`,
    complete: total > 0 && remaining === 0,
  };
}

/**
 * A match can only close when every checklist item is ticked — that
 * log is the audit trail if a result is disputed.
 */
export function closeMatchState(match) {
  const progress = checklistProgress(match);
  if (match?.closed_at) {
    return { canClose: false, ...progress, message: 'Match closed' };
  }
  if (progress.total === 0) {
    return { canClose: false, ...progress, message: 'No checklist on this match yet' };
  }
  if (progress.remaining > 0) {
    return {
      canClose: false,
      ...progress,
      message: `Close match · ${progress.remaining} item${progress.remaining === 1 ? '' : 's'} remaining`,
    };
  }
  return { canClose: true, ...progress, message: 'Close match' };
}

export function canCloseMatch(match) {
  return closeMatchState(match).canClose;
}

/** Checklist items grouped by section, in the order sections first appear. */
export function groupChecklistBySection(checklist) {
  const groups = [];
  const bySection = new Map();
  (checklist || []).forEach((item) => {
    const section = item.section || 'Checklist';
    if (!bySection.has(section)) {
      const group = { section, items: [] };
      bySection.set(section, group);
      groups.push(group);
    }
    bySection.get(section).items.push(item);
  });
  return groups;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function checklistItemWho(item) {
  if (!item?.done) return 'Tap to tick';
  const parts = [item.ticked_by, item.ticked_at ? formatDateTime(item.ticked_at) : '']
    .filter(Boolean)
    .join(' · ');
  return parts ? `✓ ${parts}` : '✓ Done';
}

/* ------------------------------------------------------------------ */
/* Overs (cricket notation)                                            */
/* ------------------------------------------------------------------ */

/**
 * Parse cricket-notation overs ("11.3", 11.3, "12", 12) into
 * { overs, balls, totalBalls }. Returns null for anything invalid —
 * including a balls digit above 5, which cannot happen in cricket.
 */
export function parseOvers(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  const match = text.match(/^(\d+)(?:\.(\d))?$/);
  if (!match) return null;
  const overs = Number(match[1]);
  const balls = match[2] === undefined ? 0 : Number(match[2]);
  if (balls > 5) return null;
  return { overs, balls, totalBalls: overs * 6 + balls };
}

export function isValidOvers(value) {
  return parseOvers(value) !== null;
}

/** Error message for an overs input, or null when it is fine. */
export function oversError(value, maxOvers) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return 'Overs are required';
  }
  const parsed = parseOvers(value);
  if (!parsed) {
    return 'Use cricket notation — 11.3 means 11 overs, 3 balls (balls digit 0–5)';
  }
  if (maxOvers && parsed.totalBalls > maxOvers * 6) {
    return `Overs cannot exceed ${maxOvers} in this match`;
  }
  return null;
}

export function formatOvers(value) {
  const parsed = parseOvers(value);
  if (!parsed) return value === null || value === undefined ? '' : String(value);
  return parsed.balls ? `${parsed.overs}.${parsed.balls}` : `${parsed.overs}`;
}

/* ------------------------------------------------------------------ */
/* Matches: ordering, grouping, summaries                              */
/* ------------------------------------------------------------------ */

export function sortMatches(matches) {
  return [...(matches || [])].sort((a, b) => {
    const dayA = a.day ?? Number.MAX_SAFE_INTEGER;
    const dayB = b.day ?? Number.MAX_SAFE_INTEGER;
    if (dayA !== dayB) return dayA - dayB;
    const dateA = a.date || '';
    const dateB = b.date || '';
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    const timeA = a.start_time || '';
    const timeB = b.start_time || '';
    if (timeA !== timeB) return timeA < timeB ? -1 : 1;
    return (a.match_number ?? 0) - (b.match_number ?? 0);
  });
}

export function formatMatchDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function matchDayLabel(match) {
  const day = match?.day ? `Day ${match.day}` : 'Matches';
  const date = formatMatchDate(match?.date);
  return date ? `${day} · ${date}` : day;
}

/** Fixtures grouped by day (falling back to date), days in order. */
export function groupMatchesByDay(matches) {
  const groups = [];
  const byKey = new Map();
  sortMatches(matches).forEach((match) => {
    const key = match.day != null ? `day-${match.day}` : `date-${match.date || 'tbc'}`;
    if (!byKey.has(key)) {
      const group = {
        key,
        day: match.day ?? null,
        date: match.date || null,
        label: matchDayLabel(match),
        matches: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    byKey.get(key).matches.push(match);
  });
  return groups;
}

export function todayISODate(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * What the official sees on match day: if any match is dated today,
 * just today's; otherwise (dates not confirmed yet) every match
 * grouped by day.
 */
export function todaysMatches(matches, today = todayISODate()) {
  const sorted = sortMatches(matches);
  const todayList = sorted.filter((m) => m.date && m.date === today);
  if (todayList.length) {
    return { isToday: true, date: today, matches: todayList, groups: groupMatchesByDay(todayList) };
  }
  return { isToday: false, date: today, matches: sorted, groups: groupMatchesByDay(sorted) };
}

/** The match to highlight: a live one first, else the next unplayed. */
export function nextMatch(matches) {
  const sorted = sortMatches(matches);
  return (
    sorted.find((m) => m.status === 'live') ||
    sorted.find((m) => m.status === 'toss') ||
    sorted.find((m) => m.status === 'scheduled') ||
    null
  );
}

export function inningsLine(innings) {
  if (!innings) return '';
  const overs = formatOvers(innings.overs);
  return `${innings.team} ${innings.runs}/${innings.wickets}${overs ? ` (${overs} ov)` : ''}`;
}

export function resultSummary(match) {
  if (!match) return '';
  if (match.status === 'abandoned') return 'Abandoned';
  const result = match.result;
  if (result?.margin_text) return result.margin_text;
  if (result?.winner) return `${result.winner} won`;
  if (result?.outcome === 'tie') return 'Match tied';
  if (result?.outcome === 'no_result') return 'No result';
  if (match.innings?.length) return match.innings.map(inningsLine).join(' · ');
  return '';
}

export function tossSummary(match) {
  const toss = match?.toss;
  if (!toss?.winner) return '';
  const decision = toss.decision === 'bowl' ? 'bowl first' : 'bat first';
  const who = [toss.recorded_by, toss.recorded_at ? formatDateTime(toss.recorded_at) : '']
    .filter(Boolean)
    .join(' · ');
  return `${toss.winner} won the toss and chose to ${decision}${who ? ` · ${who}` : ''}`;
}

/**
 * Per-match officials the organiser assigns by name. Records made
 * before commentator/streaming/photographer existed simply lack
 * those keys — a missing key is unassigned and renders nothing.
 */
export const OFFICIAL_ROLES = [
  { key: 'umpire1', label: 'Umpire 1' },
  { key: 'umpire2', label: 'Umpire 2' },
  { key: 'scorer', label: 'Scorer' },
  { key: 'commentator', label: 'Commentator' },
  { key: 'streaming_operator', label: 'Live streaming' },
  { key: 'photographer', label: 'Photographer' },
];

export function officialsSummary(match) {
  const o = match?.officials || {};
  return OFFICIAL_ROLES.filter(({ key }) => o[key])
    .map(({ key, label }) => `${label}: ${o[key]}`)
    .join(' · ');
}

/** Officials form state from a match (missing roles start blank). */
export function officialsFormFromMatch(match) {
  const o = match?.officials || {};
  return Object.fromEntries(OFFICIAL_ROLES.map(({ key }) => [key, o[key] || '']));
}

/** Officials payload for the match PATCH (blank name = unassigned). */
export function buildOfficialsPayload(form) {
  return Object.fromEntries(
    OFFICIAL_ROLES.map(({ key }) => {
      const value = typeof form?.[key] === 'string' ? form[key].trim() : form?.[key];
      return [key, value || null];
    })
  );
}

/* ------------------------------------------------------------------ */
/* Points table                                                        */
/* ------------------------------------------------------------------ */

export function formatNrr(nrr) {
  if (nrr === null || nrr === undefined || Number.isNaN(Number(nrr))) return '—';
  const value = Number(nrr);
  const text = Math.abs(value).toFixed(3);
  if (value > 0) return `+${text}`;
  if (value < 0) return `-${text}`;
  return text;
}

export function formatPointsRow(row, position) {
  return {
    position: position ?? '',
    team: row?.team || '',
    played: row?.played ?? 0,
    won: row?.won ?? 0,
    lost: row?.lost ?? 0,
    tied: row?.tied ?? 0,
    noResult: row?.no_result ?? 0,
    points: row?.points ?? 0,
    nrr: formatNrr(row?.nrr),
  };
}

/* ------------------------------------------------------------------ */
/* Playing XI                                                          */
/* ------------------------------------------------------------------ */

/**
 * An XI locks at exactly 11. Fewer is allowed only when the whole
 * auction squad is smaller than 11 — and then with a clear warning.
 */
export function xiLockState(selectedCount, squadSize) {
  if (selectedCount === 11) {
    return { canLock: true, warning: null, message: 'Lock playing XI' };
  }
  if (selectedCount > 11) {
    return {
      canLock: false,
      warning: 'More than 11 selected — deselect someone first.',
      message: `${selectedCount} selected — only 11 can play`,
    };
  }
  if (squadSize && squadSize < 11 && selectedCount === squadSize && selectedCount > 0) {
    return {
      canLock: true,
      warning: `Squad has only ${squadSize} players — locking an XI of ${selectedCount}.`,
      message: `Lock XI of ${selectedCount} (squad smaller than 11)`,
    };
  }
  const left = 11 - selectedCount;
  return {
    canLock: false,
    warning: null,
    message: `Select ${left} more to lock XI`,
  };
}

/* ------------------------------------------------------------------ */
/* Result entry form (+ CricHeroes photo parse pre-fill)               */
/* ------------------------------------------------------------------ */

export function emptyResultForm(match) {
  return {
    innings: [
      { team: match?.team_a || '', runs: '', wickets: '', overs: '' },
      { team: match?.team_b || '', runs: '', wickets: '', overs: '' },
    ],
    outcome: '',
    man_of_match: '',
    top_batter: '',
    top_bowler: '',
    result_photo_url: '',
    parsedWinner: '',
    parsedMargin: '',
  };
}

export function resultFormFromMatch(match) {
  const form = emptyResultForm(match);
  (match?.innings || []).forEach((inn, i) => {
    const idx = form.innings.findIndex(
      (f) => f.team && inn.team && f.team.toLowerCase() === String(inn.team).toLowerCase()
    );
    const target = idx >= 0 ? idx : i;
    if (form.innings[target]) {
      form.innings[target] = {
        team: inn.team || form.innings[target].team,
        runs: inn.runs ?? '',
        wickets: inn.wickets ?? '',
        overs: inn.overs ?? '',
      };
    }
  });
  form.outcome =
    match?.result?.outcome === 'tie' || match?.result?.outcome === 'no_result'
      ? match.result.outcome
      : '';
  form.man_of_match = match?.man_of_match || '';
  form.top_batter = match?.top_batter || '';
  form.top_bowler = match?.top_bowler || '';
  form.result_photo_url = match?.result_photo_url || '';
  return form;
}

function cloneForm(form) {
  return { ...form, innings: (form.innings || []).map((i) => ({ ...i })) };
}

/**
 * Pre-fill the result form from a parse-photo response. This NEVER
 * saves anything — it only fills fields for the official to confirm
 * or correct. A missing/partial parse leaves the manual form usable
 * with whatever was extracted.
 */
export function applyParseToResultForm(form, parseResponse) {
  const next = cloneForm(form);
  const parsed = parseResponse?.parsed || null;
  const notes = parseResponse?.notes || [];
  const photoUrl = parseResponse?.photo_url || '';
  const filledFields = [];

  if (photoUrl) {
    next.result_photo_url = photoUrl;
    filledFields.push('result_photo_url');
  }
  if (!parsed) {
    return { form: next, notes, photoUrl, filledFields, parsedToss: null };
  }

  (parsed.innings || []).forEach((inn, i) => {
    if (!inn) return;
    let idx = next.innings.findIndex(
      (f) => f.team && inn.team && f.team.toLowerCase() === String(inn.team).trim().toLowerCase()
    );
    if (idx < 0) idx = i;
    if (!next.innings[idx]) return;
    ['runs', 'wickets', 'overs'].forEach((field) => {
      if (inn[field] !== null && inn[field] !== undefined && inn[field] !== '') {
        next.innings[idx][field] = inn[field];
        filledFields.push(`innings[${idx}].${field}`);
      }
    });
  });

  if (parsed.man_of_match) {
    next.man_of_match = parsed.man_of_match;
    filledFields.push('man_of_match');
  }
  if (parsed.winner) {
    next.parsedWinner = parsed.winner;
    filledFields.push('winner');
  }
  if (parsed.margin_text) {
    next.parsedMargin = parsed.margin_text;
    filledFields.push('margin_text');
  }

  return { form: next, notes, photoUrl, filledFields, parsedToss: parsed.toss || null };
}

export function validateResultForm(form, match) {
  const errors = [];
  const innings = form?.innings || [];
  if (form?.outcome !== 'no_result') {
    innings.forEach((inn, i) => {
      const label = inn.team || `Innings ${i + 1}`;
      if (inn.runs === '' || inn.runs === null || inn.runs === undefined) {
        errors.push(`${label}: runs are required`);
      } else if (!Number.isInteger(Number(inn.runs)) || Number(inn.runs) < 0) {
        errors.push(`${label}: runs must be a whole number, 0 or more`);
      }
      if (inn.wickets === '' || inn.wickets === null || inn.wickets === undefined) {
        errors.push(`${label}: wickets are required`);
      } else if (
        !Number.isInteger(Number(inn.wickets)) ||
        Number(inn.wickets) < 0 ||
        Number(inn.wickets) > 10
      ) {
        errors.push(`${label}: wickets must be between 0 and 10`);
      }
      const err = oversError(inn.overs, match?.overs);
      if (err) errors.push(`${label}: ${err}`);
    });
  }
  return errors;
}

export function buildResultPayload(form) {
  const payload = {
    innings: (form.innings || []).map((inn) => ({
      team: inn.team,
      runs: Number(inn.runs),
      wickets: Number(inn.wickets),
      overs: Number(inn.overs),
    })),
  };
  if (form.outcome) payload.outcome = form.outcome;
  if (form.man_of_match?.trim()) payload.man_of_match = form.man_of_match.trim();
  if (form.top_batter?.trim()) payload.top_batter = form.top_batter.trim();
  if (form.top_bowler?.trim()) payload.top_bowler = form.top_bowler.trim();
  if (form.result_photo_url) payload.result_photo_url = form.result_photo_url;
  return payload;
}

/* ------------------------------------------------------------------ */
/* Public page / notifications                                         */
/* ------------------------------------------------------------------ */

function normalizePerformer(entry, valueKeys) {
  if (!entry) return null;
  if (typeof entry === 'string') return { name: entry, team: '', value: '' };
  const name = entry.name || entry.player || entry.player_name || '';
  if (!name) return null;
  let value = '';
  for (const key of valueKeys) {
    if (entry[key] !== null && entry[key] !== undefined && entry[key] !== '') {
      value = entry[key];
      break;
    }
  }
  return { name, team: entry.team || entry.team_name || '', value };
}

export function normalizeTopPerformers(topPerformers) {
  const tp = topPerformers || {};
  const list = (entries, keys) =>
    (Array.isArray(entries) ? entries : [entries].filter(Boolean))
      .map((e) => normalizePerformer(e, keys))
      .filter(Boolean);
  return {
    batters: list(tp.batters, ['runs', 'value', 'count', 'score']),
    bowlers: list(tp.bowlers, ['wickets', 'value', 'count']),
    manOfMatch: list(tp.man_of_match, ['count', 'awards', 'value']),
  };
}

export function recipientsLabel(recipients) {
  if (Array.isArray(recipients)) return recipients.join(', ');
  return recipients || '';
}
