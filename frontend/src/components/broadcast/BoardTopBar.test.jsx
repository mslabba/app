import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import BoardTopBar from './BoardTopBar';

function renderBar(props = {}) {
  return renderToStaticMarkup(
    <BoardTopBar event={{ name: 'City Premier League', logo_url: 'https://example.com/city-premier-league-logo.png' }} {...props} />
  );
}

describe('BoardTopBar', () => {
  it('renders the event logo + name on the left and PowerAuction on the right', () => {
    const html = renderBar();
    expect(html).toContain('https://example.com/city-premier-league-logo.png');
    expect(html).toContain('CITY PREMIER LEAGUE');
    expect(html).toContain('/images/sports/logo-final.png');
    expect(html).toContain('Powered by PowerAuction');
    // Event on the left, PowerAuction on the right.
    expect(html.indexOf('CITY PREMIER LEAGUE')).toBeLessThan(
      html.indexOf('Powered by PowerAuction')
    );
    expect(html.indexOf('city-premier-league-logo.png')).toBeLessThan(
      html.indexOf('/images/sports/logo-final.png')
    );
  });

  it('normalises a Google Drive event logo URL', () => {
    const html = renderBar({
      event: {
        name: 'City Premier League',
        logo_url: 'https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
      },
    });
    expect(html).toContain(
      'https://lh3.googleusercontent.com/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz=w1200'
    );
    expect(html).toContain('CITY PREMIER LEAGUE');
  });

  it('shows just the event name when there is no event logo', () => {
    const html = renderBar({
      event: { name: 'City Premier League', logo_url: null },
    });
    expect(html).toContain('CITY PREMIER LEAGUE');
    expect(html).not.toContain('city-premier-league-logo.png');
    expect(html).toContain('/images/sports/logo-final.png');
    expect(html).toContain('Powered by PowerAuction');
  });

  it('does not crash when there is no event at all', () => {
    const html = renderToStaticMarkup(<BoardTopBar event={null} />);
    expect(html).toContain('/images/sports/logo-final.png');
    expect(html).toContain('Powered by PowerAuction');
    const noPropHtml = renderToStaticMarkup(<BoardTopBar />);
    expect(noPropHtml).toContain('Powered by PowerAuction');
  });

  it('has the thin cyan divider below the bar', () => {
    const html = renderBar();
    expect(html).toContain('border-cyan-400');
  });
});
