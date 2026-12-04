import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PlayerCard from './PlayerCard';
import {
  SAMPLE_CARD_CURRENT_BID,
  SAMPLE_CARD_PLAYER,
} from '../lib/playerCardConfig';

function renderCard(props = {}) {
  return renderToStaticMarkup(
    <PlayerCard
      player={SAMPLE_CARD_PLAYER}
      leagueName="FASHION PREMIER LEAGUE"
      categoryName={SAMPLE_CARD_PLAYER.category_name}
      currentBid={SAMPLE_CARD_CURRENT_BID}
      {...props}
    />
  );
}

describe('PlayerCard (issue #92)', () => {
  it('renders the uploaded template with the stored serial', () => {
    const html = renderCard();
    // Serial is the STORED serial_number 27, zero-padded ("027").
    expect(html).toContain('027');
    expect(html).toContain('ARJUN NAIR');
    expect(html).toContain('PLATINUM');
    expect(html).toContain('ALL-ROUNDER');
    expect(html).toContain('42');
    expect(html).toContain('1,186');
    expect(html).toContain('38');
    expect(html).toContain('142.6');
    expect(html).toContain('STRIKE RATE');
    expect(html).toContain('\u20B910,000');
    expect(html).toContain('\u20B924,000');
    expect(html).toContain('PowerAuction');
    expect(html).toContain('FASHION PREMIER LEAGUE');
  });

  it('hides fields the organiser switched off', () => {
    const html = renderCard({
      config: {
        showSerial: false,
        showRuns: false,
        showStrikeRate: false,
        showCurrentBid: false,
        showLeagueBadge: false,
      },
    });
    expect(html).not.toContain('027');
    expect(html).not.toContain('1,186');
    expect(html).not.toContain('142.6');
    expect(html).not.toContain('\u20B924,000');
    expect(html).not.toContain('FASHION PREMIER LEAGUE');
    // Everything else still shows.
    expect(html).toContain('ARJUN NAIR');
    expect(html).toContain('PLATINUM');
    expect(html).toContain('38');
    expect(html).toContain('\u20B910,000');
  });

  it('shows no serial badge for a player without a stored serial', () => {
    const html = renderCard({
      player: { ...SAMPLE_CARD_PLAYER, serial_number: null },
    });
    expect(html).not.toContain('027');
    expect(html).toContain('ARJUN NAIR');
  });

  it('serves the photo at board size, not the old w400 (Drive) / untransformed (Cloudinary)', () => {
    const driveHtml = renderCard({
      photoSrc:
        'https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
    });
    expect(driveHtml).toContain(
      'https://lh3.googleusercontent.com/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz=w1600'
    );
    const cloudinaryHtml = renderCard({
      photoSrc:
        'https://res.cloudinary.com/drok5rkeb/image/upload/v1764000000/auction_players/sanjay.jpg',
    });
    expect(cloudinaryHtml).toContain('w_1600,c_limit,q_auto,f_auto');
  });

  it('shows the PowerAuction logo top-left and the league logo top-right when provided', () => {
    const html = renderCard({
      leagueLogoUrl: 'https://example.com/city-premier-league-logo.png',
    });
    expect(html).toContain('/images/sports/logo-final.png');
    expect(html).toContain('https://example.com/city-premier-league-logo.png');
    expect(html).toContain('FASHION PREMIER LEAGUE');
  });

  it('falls back to the shield icon when no league logo is provided', () => {
    const html = renderCard();
    expect(html).toContain('/images/sports/logo-final.png');
    expect(html).not.toContain('city-premier-league-logo.png');
  });

  it('scales the base font up on the full-screen board via baseFontMax', () => {
    const html = renderCard({ baseFontMax: 32 });
    expect(html).toContain('clamp(9px, 1.35vw, 32px)');
    const defaultHtml = renderCard();
    expect(defaultHtml).toContain('clamp(9px, 1.35vw, 16px)');
  });

  it('fits the photo in a square frame without stretching it', () => {
    const html = renderCard({
      photoSrc: 'https://example.com/vikram.jpg',
    });
    // Contain, not cover: the whole photo shows, never stretched or
    // cropped, on the navy filler inside a bordered square.
    expect(html).toContain('object-contain');
    expect(html).not.toContain('object-cover');
    expect(html).toContain('aspect-square');
    expect(html).toContain('border-cyan-400');
  });

  it('shows the serial once, above the photo in a box', () => {
    const html = renderCard({
      photoSrc: 'https://example.com/vikram.jpg',
    });
    // The serial sits above the photo, never overlapping it — so it
    // appears before the photo img in the markup, and only once.
    // (The photo URL itself also appears in React's preload link at
    // the top, so the img tag — not the URL — is the marker.)
    expect((html.match(/027/g) || []).length).toBe(1);
    expect(html.indexOf('027')).toBeLessThan(html.indexOf('<img'));
    expect(html).toContain('bg-cyan-400');
  });

  it('shows the speciality under the name when the player has one', () => {
    const html = renderCard({
      player: { ...SAMPLE_CARD_PLAYER, specialty: 'Right-arm fast bowler' },
    });
    expect(html).toContain('Right-arm fast bowler');
    // And nothing extra when the player has none.
    expect(renderCard()).not.toContain('Right-arm fast bowler');
  });

  it('hideHeader drops the card header (the boards put the logos in a page header)', () => {
    const html = renderCard({ hideHeader: true });
    expect(html).not.toContain('PowerAuction');
    expect(html).not.toContain('/images/sports/logo-final.png');
    expect(html).not.toContain('FASHION PREMIER LEAGUE');
    // The card itself still shows.
    expect(html).toContain('ARJUN NAIR');
    expect(html).toContain('027');
  });

  it('renders the stadium template when the config picks it, classic otherwise', () => {
    const stadiumHtml = renderCard({
      config: { template: 'stadium', stadiumTheme: 'gold' },
      player: {
        ...SAMPLE_CARD_PLAYER,
        batting_style: 'RIGHT HAND',
        base_price: 200000,
      },
    });
    expect(stadiumHtml).toContain('player-card-stadium');
    expect(stadiumHtml).toContain('RIGHT HAND');
    expect(stadiumHtml).toContain('\u20B92,00,000');
    expect(stadiumHtml).toContain('#f5b301');
    // The stadium design has no header row or current-bid box.
    expect(stadiumHtml).not.toContain('PowerAuction');
    expect(stadiumHtml).not.toContain('\u20B924,000');

    // Default (no template picked) is still the classic card.
    const classicHtml = renderCard();
    expect(classicHtml).not.toContain('player-card-stadium');
    expect(classicHtml).toContain('PowerAuction');
    expect(classicHtml).toContain('\u20B924,000');
  });
});
