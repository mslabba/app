import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import BoardPlayerView from './BoardPlayerView';

const PLAYER = {
  name: 'Shubman Gill',
  photo_url: 'https://example.com/shubman.jpg',
  position: 'Batsman',
  specialty: 'Right Hand',
  stats: { matches: 26, runs: 756, wickets: 15 },
  base_price: 200000,
  serial_number: 1,
};

function renderView(props = {}) {
  return renderToStaticMarkup(
    <BoardPlayerView
      player={PLAYER}
      serial="001"
      categoryName="A+"
      currentBid={250000}
      basePrice={200000}
      hasBids
      leadingTeam={{ name: 'Kochi Strikers', logoUrl: 'https://example.com/kochi.png' }}
      {...props}
    />
  );
}

describe('BoardPlayerView', () => {
  it('shows CURRENT BID + leading team + opening price when bids exist', () => {
    const html = renderView();
    expect(html).toContain('CURRENT BID');
    expect(html).toContain('\u20B92,50,000');
    expect(html).toContain('LEADING TEAM');
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).toContain('https://example.com/kochi.png');
    expect(html).toContain('OPENING PRICE');
    expect(html).toContain('\u20B92,00,000');
    expect(html).not.toContain('AWAITING FIRST BID');
  });

  it('shows OPENING PRICE + AWAITING FIRST BID and no leading team when no bids exist', () => {
    const html = renderView({
      hasBids: false,
      currentBid: null,
      leadingTeam: null,
    });
    expect(html).toContain('OPENING PRICE');
    expect(html).toContain('\u20B92,00,000');
    expect(html).toContain('AWAITING FIRST BID');
    expect(html).not.toContain('CURRENT BID');
    expect(html).not.toContain('LEADING TEAM');
    expect(html).not.toContain('KOCHI STRIKERS');
    expect(html).not.toContain('\u20B92,50,000');
  });

  it('falls back to a shield when the leading team has no logo', () => {
    const html = renderView({
      leadingTeam: { name: 'Kochi Strikers', logoUrl: null },
    });
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).not.toContain('kochi.png');
  });

  it('shows the serial once, above the photo in a box', () => {
    const html = renderView();
    // The serial sits above the photo, never overlapping it — so it
    // appears before the photo img in the markup, and only once.
    // (The photo URL itself also appears in React's preload link at
    // the top, so the img tag — not the URL — is the marker.)
    expect((html.match(/001/g) || []).length).toBe(1);
    expect(html.indexOf('001')).toBeLessThan(html.indexOf('<img'));
    expect(html).toContain('bg-cyan-400');
  });

  it('renders the stats row', () => {
    const html = renderView();
    expect(html).toContain('26');
    expect(html).toContain('756');
    expect(html).toContain('15');
    expect(html).toContain('MATCHES');
    expect(html).toContain('RUNS');
    expect(html).toContain('WICKETS');
  });

  it('shows the speciality when present and nothing extra when absent', () => {
    expect(renderView()).toContain('Right Hand');
    const html = renderView({
      player: { ...PLAYER, specialty: null },
    });
    expect(html).not.toContain('Right Hand');
    expect(html).toContain('SHUBMAN GILL');
  });

  it('fits the photo in a square frame without stretching it', () => {
    const html = renderView();
    // Contain, not cover: the whole photo shows, never stretched or
    // cropped, on the navy filler inside a bordered square.
    expect(html).toContain('object-contain');
    expect(html).not.toContain('object-cover');
    expect(html).toContain('aspect-square');
    expect(html).toContain('border-cyan-400');
    expect(html).toContain('https://example.com/shubman.jpg');
  });

  it('serves a Drive photo at board size', () => {
    const html = renderView({
      player: {
        ...PLAYER,
        photo_url:
          'https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
      },
    });
    expect(html).toContain(
      'https://lh3.googleusercontent.com/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz=w1600'
    );
  });

  it('renders the name, role pill and category badge', () => {
    const html = renderView();
    expect(html).toContain('SHUBMAN GILL');
    expect(html).toContain('BATSMAN');
    expect(html).toContain('A+');
  });
});
