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

describe('BoardPlayerView — Stadium template', () => {
  const STADIUM = { template: 'stadium', stadiumTheme: 'red' };
  const PLAYER_WITH_SR = {
    ...PLAYER,
    stats: { matches: 26, runs: 756, wickets: 15, strike_rate: 142.6 },
  };

  function renderStadium(props = {}, player = PLAYER_WITH_SR) {
    return renderToStaticMarkup(
      <BoardPlayerView
        player={player}
        serial="001"
        categoryName="A+"
        currentBid={250000}
        basePrice={200000}
        hasBids
        leadingTeam={{ name: 'Kochi Strikers', logoUrl: 'https://example.com/kochi.png' }}
        cardConfig={STADIUM}
        {...props}
      />
    );
  }

  it('renders the stadium background in the selected colourway', () => {
    const html = renderStadium();
    expect(html).toContain('player-card-stadium-bg.jpg');
    expect(html).toContain('data-theme="red"');
    // Red accent, sampled from the shared design's serial pill.
    expect(html).toContain('#ff2020');
    // Classic navy gradient is gone.
    expect(html).not.toContain('#040b26');
    expect(html).not.toContain('bg-[#1e40af]');
  });

  it('shows the batting banner when a style is stored, in place of the speciality line', () => {
    const html = renderStadium(
      {},
      { ...PLAYER_WITH_SR, extra_fields: { batting_style: 'Left Hand' } }
    );
    expect(html).toContain('Left Hand');
    // The speciality ("Right Hand") is not also shown.
    expect(html).not.toContain('Right Hand');
  });

  it('falls back to the speciality line when no batting style is stored', () => {
    const html = renderStadium();
    expect(html).toContain('Right Hand');
  });

  it('shows matches/runs/wickets only — no strike rate, like the 16:9 card', () => {
    const html = renderStadium();
    expect(html).toContain('MATCHES');
    expect(html).toContain('RUNS');
    expect(html).toContain('WICKETS');
    expect(html).not.toContain('STRIKE RATE');
    expect(html).not.toContain('142.6');
  });

  it('still shows the live current bid + leading team when bids exist', () => {
    const html = renderStadium();
    expect(html).toContain('CURRENT BID');
    expect(html).toContain('\u20B92,50,000');
    expect(html).toContain('LEADING TEAM');
    expect(html).toContain('KOCHI STRIKERS');
    expect(html).toContain('OPENING PRICE');
    expect(html).toContain('\u20B92,00,000');
    expect(html).not.toContain('AWAITING FIRST BID');
  });

  it('shows OPENING PRICE + AWAITING FIRST BID when no bids exist', () => {
    const html = renderStadium({ hasBids: false, currentBid: null, leadingTeam: null });
    expect(html).toContain('OPENING PRICE');
    expect(html).toContain('\u20B92,00,000');
    expect(html).toContain('AWAITING FIRST BID');
    expect(html).not.toContain('CURRENT BID');
  });

  it('fills the photo frame (object-cover) in Stadium mode', () => {
    const html = renderStadium();
    expect(html).toContain('object-cover');
    expect(html).toContain('https://example.com/shubman.jpg');
  });

  it('honours the photo toggle — no player photo when switched off', () => {
    const html = renderStadium(
      {
        hasBids: false,
        currentBid: null,
        leadingTeam: null,
        cardConfig: { ...STADIUM, showPhoto: false },
      },
      PLAYER_WITH_SR
    );
    expect(html).not.toContain('https://example.com/shubman.jpg');
    // The board's bid panel still carries the opening price.
    expect(html).toContain('\u20B92,00,000');
  });

  it('honours the serial and opening-price toggles', () => {
    const html = renderStadium({
      hasBids: false,
      currentBid: null,
      leadingTeam: null,
      cardConfig: { ...STADIUM, showSerial: false, showBasePrice: false },
    });
    expect(html).not.toContain('001');
    expect(html).not.toContain('OPENING PRICE');
    expect(html).not.toContain('\u20B92,00,000');
    expect(html).toContain('AWAITING FIRST BID');
  });

  it('falls back to Classic for an unknown template id', () => {
    const html = renderView({
      cardConfig: { template: 'neon', stadiumTheme: 'red' },
      player: PLAYER_WITH_SR,
    });
    expect(html).not.toContain('player-card-stadium-bg.jpg');
    expect(html).toContain('bg-cyan-400');
    expect(html).toContain('STRIKE RATE');
  });

  it('Classic shows the strike rate — the board keeps its four-stat row', () => {
    const html = renderToStaticMarkup(
      <BoardPlayerView
        player={PLAYER_WITH_SR}
        serial="001"
        categoryName="A+"
        currentBid={250000}
        basePrice={200000}
        hasBids
        leadingTeam={{ name: 'Kochi Strikers', logoUrl: 'https://example.com/kochi.png' }}
      />
    );
    expect(html).toContain('STRIKE RATE');
    expect(html).toContain('142.6');
    expect(html).not.toContain('player-card-stadium-bg.jpg');
  });
});
