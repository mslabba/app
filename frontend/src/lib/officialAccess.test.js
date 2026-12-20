import {
  grantByRole,
  grantStatusText,
  isValidPin,
  officialPath,
  officialUrl,
  shareText,
} from './officialAccess';

describe('official access helpers', () => {
  test('PIN is exactly 6 digits', () => {
    expect(isValidPin('123456')).toBe(true);
    expect(isValidPin('12345')).toBe(false);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('12a456')).toBe(false);
    expect(isValidPin('')).toBe(false);
    expect(isValidPin(null)).toBe(false);
  });

  test('path and url', () => {
    expect(officialPath('tok')).toBe('/official/tok');
    expect(officialUrl('https://thepowerauction.com/', 'tok')).toBe(
      'https://thepowerauction.com/official/tok'
    );
  });

  test('share text carries link and PIN for the organiser to send', () => {
    const text = shareText({
      origin: 'https://thepowerauction.com',
      token: 'tok123',
      pin: '482910',
      officialName: 'Ravi',
      roleLabel: 'Umpire 1',
      match: { match_number: 3, team_a: 'Pitavo', team_b: 'Figleaves' },
    });
    expect(text).toContain('Ravi');
    expect(text).toContain('Umpire 1');
    expect(text).toContain('Match 3: Pitavo vs Figleaves');
    expect(text).toContain('https://thepowerauction.com/official/tok123');
    expect(text).toContain('PIN: 482910');
  });

  test('grantByRole keeps the latest grant per role', () => {
    const byRole = grantByRole([
      { role: 'umpire1', state: 'revoked', created_at: '2026-12-20T10:00:00Z' },
      { role: 'umpire1', state: 'active', created_at: '2026-12-20T11:00:00Z' },
      { role: 'scorer', state: 'active', created_at: '2026-12-20T10:00:00Z' },
    ]);
    expect(byRole.umpire1.state).toBe('active');
    expect(byRole.scorer.state).toBe('active');
    expect(grantByRole(null)).toEqual({});
  });

  test('status text', () => {
    expect(grantStatusText(null)).toMatch(/No access/);
    expect(grantStatusText({ state: 'revoked' })).toMatch(/revoked/);
    expect(grantStatusText({ state: 'expired' })).toMatch(/expired/);
    expect(grantStatusText({ state: 'active', pin_locked: true })).toMatch(/locked/);
    expect(grantStatusText({ state: 'active' })).toMatch(/not used/);
    expect(grantStatusText({ state: 'active', last_used_at: 'x' })).toMatch(/used/);
  });
});
