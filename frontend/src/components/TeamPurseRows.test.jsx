import { renderToStaticMarkup } from 'react-dom/server';
import TeamPurseRows from './TeamPurseRows';

const TEAM = { budget: 300000, spent: 163000, remaining: 137000 };

describe('TeamPurseRows', () => {
  it('shows the safe bid next to the remaining purse', () => {
    const html = renderToStaticMarkup(<TeamPurseRows team={TEAM} safeBid={117000} />);
    expect(html).toContain('Remaining');
    expect(html).toContain('₹1,37,000');
    expect(html).toContain('Safe bid');
    expect(html).toContain('₹1,17,000');
    // Safe bid sits after Remaining in the card.
    expect(html.indexOf('Safe bid')).toBeGreaterThan(html.indexOf('Remaining'));
  });

  it('shows an em-dash, not a number, when no safe bid is available', () => {
    for (const safeBid of [null, undefined]) {
      const html = renderToStaticMarkup(<TeamPurseRows team={TEAM} safeBid={safeBid} />);
      expect(html).toContain('Safe bid');
      expect(html).toContain('—');
      expect(html).not.toContain('₹1,17,000');
    }
  });

  it('keeps the other purse figures unchanged', () => {
    const html = renderToStaticMarkup(<TeamPurseRows team={TEAM} safeBid={117000} />);
    expect(html).toContain('Total Budget');
    expect(html).toContain('₹3,00,000');
    expect(html).toContain('Spent');
    expect(html).toContain('₹1,63,000');
  });
});
