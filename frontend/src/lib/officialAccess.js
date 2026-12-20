/**
 * Official access (private link + PIN per official, no account) —
 * pure helpers for the organiser panel and the official PIN screen.
 */

export const PIN_LENGTH = 6;

export function isValidPin(pin) {
  return typeof pin === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

export function officialPath(token) {
  return `/official/${token}`;
}

export function officialUrl(origin, token) {
  return `${String(origin || '').replace(/\/$/, '')}${officialPath(token)}`;
}

/** Text the organiser copies and shares himself (e.g. WhatsApp). */
export function shareText({ origin, token, pin, officialName, roleLabel, match }) {
  const fixture = match
    ? `Match ${match.match_number}: ${match.team_a} vs ${match.team_b}`
    : 'your match';
  return [
    `Hi ${officialName}, you are ${roleLabel} for ${fixture}.`,
    `Open your private match link: ${officialUrl(origin, token)}`,
    `PIN: ${pin}`,
    'No account needed — the link opens only your match.',
  ].join('\n');
}

/** Latest grant per role from the organiser list response. */
export function grantByRole(grants) {
  const out = {};
  for (const grant of grants || []) {
    const existing = out[grant.role];
    if (!existing || (grant.created_at || '') >= (existing.created_at || '')) {
      out[grant.role] = grant;
    }
  }
  return out;
}

export function grantStatusText(grant) {
  if (!grant) return 'No access link yet';
  if (grant.state === 'revoked') return 'Link revoked';
  if (grant.state === 'expired') return 'Link expired';
  if (grant.pin_locked) return 'PIN locked after wrong attempts (15 minutes)';
  return grant.last_used_at ? 'Link active · used' : 'Link active · not used yet';
}
