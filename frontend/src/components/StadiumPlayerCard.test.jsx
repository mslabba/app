import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import StadiumPlayerCard from './StadiumPlayerCard';
import { SAMPLE_STADIUM_PLAYER } from '../lib/playerCardConfig';

function renderCard(props = {}) {
  return renderToStaticMarkup(
    <StadiumPlayerCard
      player={SAMPLE_STADIUM_PLAYER}
      categoryName={SAMPLE_STADIUM_PLAYER.category_name}
      {...props}
    />
  );
}

describe('StadiumPlayerCard (stadium template)', () => {
  it('renders the shared design: pills, name, banner, stats, photo + opening price', () => {
    const html = renderCard();
    expect(html).toContain('player-card-stadium');
    // Serial is the STORED serial_number 27, zero-padded ("027").
    expect(html).toContain('027');
    expect(html).toContain('ARJUN NAIR');
    expect(html).toContain('PLATINUM');
    expect(html).toContain('ALL-ROUNDER');
    expect(html).toContain('RIGHT HAND');
    expect(html).toContain('42');
    expect(html).toContain('1,186');
    expect(html).toContain('38');
    expect(html).toContain('MATCHES');
    expect(html).toContain('RUNS');
    expect(html).toContain('WICKETS');
    // No strike rate on the stadium design.
    expect(html).not.toContain('STRIKE RATE');
    expect(html).toContain('OPENING PRICE');
    expect(html).toContain('\u20B92,00,000');
    // Stadium background asset + cyan default colourway.
    expect(html).toContain('/images/player-card-stadium-bg.jpg');
    expect(html).toContain('#00e5ff');
    expect(html).toContain('data-theme="cyan"');
  });

  it('applies the selected colourway', () => {
    const html = renderCard({ config: { stadiumTheme: 'gold' } });
    expect(html).toContain('data-theme="gold"');
    expect(html).toContain('#f5b301');
    expect(html).not.toContain('#00e5ff');
  });

  it('falls back to cyan for an unknown theme', () => {
    const html = renderCard({ config: { stadiumTheme: 'nope' } });
    expect(html).toContain('data-theme="cyan"');
  });

  it('omits the batting banner when no batting style is stored', () => {
    const html = renderCard({
      player: { ...SAMPLE_STADIUM_PLAYER, batting_style: undefined },
    });
    expect(html).not.toContain('RIGHT HAND');
    expect(html).toContain('ARJUN NAIR');
  });

  it('shows no stats row when the player has no stats', () => {
    const html = renderCard({
      player: { ...SAMPLE_STADIUM_PLAYER, stats: null },
    });
    expect(html).not.toContain('MATCHES');
    expect(html).not.toContain('RUNS');
    expect(html).toContain('ARJUN NAIR');
  });

  it('hides fields the organiser switched off', () => {
    const html = renderCard({
      config: {
        showSerial: false,
        showRuns: false,
        showBasePrice: false,
      },
    });
    expect(html).not.toContain('027');
    expect(html).not.toContain('1,186');
    expect(html).not.toContain('OPENING PRICE');
    expect(html).not.toContain('\u20B92,00,000');
    expect(html).toContain('ARJUN NAIR');
    expect(html).toContain('38');
  });

  it('hides the photo column when the photo is switched off, but keeps the price', () => {
    const html = renderCard({
      config: { showPhoto: false },
      photoSrc: 'https://example.com/arjun.jpg',
    });
    expect(html).not.toContain('arjun.jpg');
    expect(html).toContain('ARJUN NAIR');
    // The price normally lives on the photo frame, so with no photo
    // it falls back to the content column instead of vanishing.
    expect(html).toContain('\u20B92,00,000');
  });

  it('fills the photo frame (object-cover) and serves it at board size', () => {
    const html = renderCard({
      photoSrc:
        'https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
    });
    expect(html).toContain('object-cover');
    expect(html).toContain(
      'https://lh3.googleusercontent.com/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz=w1600'
    );
  });

  it('scales the base font up via baseFontMax', () => {
    const html = renderCard({ baseFontMax: 32 });
    expect(html).toContain('clamp(9px, 1.35vw, 32px)');
  });

  it('shows the initial placeholder when there is no photo', () => {
    const html = renderCard({ photoSrc: null });
    expect(html).toContain('>A<');
  });
});
