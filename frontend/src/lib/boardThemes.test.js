/**
 * Unit tests for display-board templates (issue #95).
 * Pure lookup — no rendering, no network.
 */
import { BOARD_THEMES, BOARD_THEME_IDS, getBoardTheme, DEFAULT_BOARD_THEME } from './boardThemes';

const REQUIRED_FIELDS = [
  'id',
  'name',
  'tagline',
  'shellBackground',
  'accent',
  'accentSoft',
  'accentBorder',
  'accentGlow',
  'ring',
  'preview',
];

describe('boardThemes', () => {
  it('offers three distinct templates, Midnight first (the shipped look)', () => {
    expect(BOARD_THEME_IDS).toEqual(['midnight', 'emerald', 'royal']);
    expect(DEFAULT_BOARD_THEME.id).toBe('midnight');
    expect(BOARD_THEMES).toHaveLength(3);
  });

  it('gives every theme all fields the boards and settings page need', () => {
    BOARD_THEMES.forEach((theme) => {
      REQUIRED_FIELDS.forEach((field) => {
        expect(theme[field]).toBeTruthy();
      });
      expect(theme.preview).toHaveLength(3);
    });
  });

  it('gives every theme a distinct backdrop and bid accent', () => {
    const backgrounds = new Set(BOARD_THEMES.map((t) => t.shellBackground));
    const accents = new Set(BOARD_THEMES.map((t) => t.accent));
    expect(backgrounds.size).toBe(3);
    expect(accents.size).toBe(3);
  });

  it('resolves a known id, tolerating case and whitespace', () => {
    expect(getBoardTheme('emerald').id).toBe('emerald');
    expect(getBoardTheme('  Royal ').id).toBe('royal');
    expect(getBoardTheme('MIDNIGHT').id).toBe('midnight');
  });

  it('falls back to Midnight for unknown or missing ids', () => {
    expect(getBoardTheme('banana').id).toBe('midnight');
    expect(getBoardTheme(undefined).id).toBe('midnight');
    expect(getBoardTheme(null).id).toBe('midnight');
    expect(getBoardTheme('').id).toBe('midnight');
    expect(getBoardTheme(42).id).toBe('midnight');
  });
});
