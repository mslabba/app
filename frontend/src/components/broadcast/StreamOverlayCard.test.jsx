import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import StreamOverlayCard from './StreamOverlayCard';

const PLAYER = {
  name: 'Shubman Gill',
  photo_url: 'https://example.com/shubman.jpg',
  position: 'Batsman',
  base_price: 200000,
  serial_number: 1,
};

function renderCard(props = {}) {
  return renderToStaticMarkup(
    <StreamOverlayCard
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

describe('StreamOverlayCard', () => {
  it('renders blank (nothing at all) with no player and no result', () => {
    const html = renderToStaticMarkup(<StreamOverlayCard player={null} result={null} />);
    expect(html).toBe('');
  });

  it('shows name, role, category, opening price, photo, current bid and leading team when bids exist', () => {
    const html = renderCard();
    expect(html).toContain('Shubman Gill');
    expect(html).toContain('Batsman');
    expect(html).toContain('A+');
    expect(html).toContain('#001');
    expect(html).toContain('https://example.com/shubman.jpg');
    expect(html).toContain('Current bid');
    expect(html).toContain('\u20B92,50,000');
    expect(html).toContain('Kochi Strikers');
    expect(html).toContain('https://example.com/kochi.png');
    expect(html).toContain('Opening price');
    expect(html).toContain('\u20B92,00,000');
    expect(html).not.toContain('Awaiting first bid');
    expect(html).not.toContain('SOLD');
  });

  it('shows opening price + AWAITING FIRST BID and no current bid when no bids exist', () => {
    const html = renderCard({ hasBids: false, currentBid: null, leadingTeam: null });
    expect(html).toContain('Opening price');
    expect(html).toContain('\u20B92,00,000');
    expect(html).toContain('Awaiting first bid');
    expect(html).not.toContain('Current bid');
    expect(html).not.toContain('Kochi Strikers');
    expect(html).not.toContain('\u20B92,50,000');
  });

  it('shows the SOLD flash with team and price when a fresh sold result is passed', () => {
    const html = renderCard({
      result: { type: 'sold', playerName: 'Shubman Gill', teamName: 'Kochi Strikers', price: 250000 },
    });
    expect(html).toContain('SOLD');
    expect(html).toContain('\u20B92,50,000');
    expect(html).toContain('to Kochi Strikers');
    expect(html).not.toContain('Current bid');
  });

  it('shows the UNSOLD flash when a fresh unsold result is passed', () => {
    const html = renderCard({
      result: { type: 'unsold', playerName: 'Shubman Gill', teamName: null, price: null },
    });
    expect(html).toContain('UNSOLD');
    expect(html).not.toContain('>SOLD<');
    expect(html).not.toContain('Current bid');
  });

  it('renders the result flash from the result alone when the player has left the block', () => {
    const html = renderToStaticMarkup(
      <StreamOverlayCard
        player={null}
        result={{
          type: 'sold',
          playerName: 'Shubman Gill',
          teamName: 'Kochi Strikers',
          price: 250000,
          photoUrl: 'https://example.com/shubman.jpg',
        }}
      />
    );
    expect(html).toContain('Shubman Gill');
    expect(html).toContain('SOLD');
    expect(html).toContain('https://example.com/shubman.jpg');
  });
});
