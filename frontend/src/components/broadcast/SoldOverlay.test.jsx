import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SoldOverlay from './SoldOverlay';

const SOLD_PROPS = {
  type: 'sold',
  playerName: 'SHUBMAN GILL',
  teamName: 'KOCHI STRIKERS',
  price: 250000,
  photoUrl: 'https://example.com/photos/shubman-gill.jpg',
  playerNumber: 1,
};

function renderOverlay(props = {}) {
  return renderToStaticMarkup(<SoldOverlay {...SOLD_PROPS} {...props} />);
}

describe('SoldOverlay', () => {
  it('sold variant: shows SOLD, team name, formatted price and the photo uncropped', () => {
    const html = renderOverlay();
    expect(html).toContain('SOLD');
    expect(html).toContain('SHUBMAN GILL');
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).toContain('₹2,50,000');
    // Square frame, photo contained — never stretched or cropped.
    expect(html).toContain('object-contain');
    expect(html).not.toContain('object-cover');
    expect(html).toContain('https://example.com/photos/shubman-gill.jpg');
  });

  it('sold variant: serial sits above the photo in the markup', () => {
    const html = renderOverlay();
    // formatSerialLabel(1) -> "Player 001". The serial box must come
    // before the photo <img> in the markup (React's server render
    // also emits a preload <link> for the image at the top, so match
    // the img tag itself, not the bare URL).
    expect(html).toContain('Player 001');
    expect(html.indexOf('Player 001')).toBeLessThan(
      html.indexOf('<img src="https://example.com/photos/shubman-gill.jpg"')
    );
  });

  it('sold variant: shows the team logo img when teamLogoUrl is provided', () => {
    const html = renderOverlay({
      teamLogoUrl: 'https://example.com/logos/kochi-strikers.png',
    });
    expect(html).toContain('https://example.com/logos/kochi-strikers.png');
    expect(html).toContain('KOCHI STRIKERS');
  });

  it('unsold variant: shows UNSOLD and the name, but no price and no team', () => {
    const html = renderOverlay({ type: 'unsold' });
    expect(html).toContain('UNSOLD');
    expect(html).toContain('SHUBMAN GILL');
    expect(html).not.toContain('₹2,50,000');
    expect(html).not.toContain('KOCHI STRIKERS');
  });

  it('shows no serial when playerNumber is null', () => {
    const html = renderOverlay({ playerNumber: null });
    expect(html).not.toContain('Player 001');
    expect(html).toContain('SHUBMAN GILL');
  });

  it('renders dismiss controls only when onDismiss is provided', () => {
    const withDismiss = renderOverlay({ onDismiss: () => {} });
    expect(withDismiss).toContain('Continue');
    expect(withDismiss).toContain('Close');

    const withoutDismiss = renderOverlay();
    expect(withoutDismiss).not.toContain('Continue');
    expect(withoutDismiss).not.toContain('Close');
  });

  it('keeps the live-region root', () => {
    const html = renderOverlay();
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="assertive"');
  });
});
