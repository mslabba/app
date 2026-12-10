import { fallbackSoldFlash } from './broadcastFlash';

const SOLD_PLAYER = {
  name: 'Shubman Gill',
  status: 'sold',
  photo_url: 'https://example.com/shubman.jpg',
  sold_to_team_name: 'Kochi Strikers',
  sold_to_team_id: 't1',
  sold_price: 250000,
};

describe('fallbackSoldFlash', () => {
  it('flashes SOLD for a sold player, preferring the last live bid', () => {
    const flash = fallbackSoldFlash(SOLD_PLAYER, { bid: 260000, team: 'Kochi Strikers' }, 7);
    expect(flash).toMatchObject({
      type: 'sold',
      playerName: 'Shubman Gill',
      teamName: 'Kochi Strikers',
      teamId: 't1',
      price: 260000,
      photoUrl: 'https://example.com/shubman.jpg',
      playerNumber: 7,
    });
  });

  it('flashes SOLD for a sold player with no live bid, from the player record', () => {
    const flash = fallbackSoldFlash(SOLD_PLAYER, null, null);
    expect(flash).toMatchObject({
      type: 'sold',
      playerName: 'Shubman Gill',
      teamName: 'Kochi Strikers',
      price: 250000,
      playerNumber: null,
    });
  });

  it('does NOT flash for an unsold player even when the lot attracted bids', () => {
    const unsold = { ...SOLD_PLAYER, status: 'unsold', sold_price: null };
    expect(fallbackSoldFlash(unsold, { bid: 260000, team: 'Kochi Strikers' }, 7)).toBeNull();
  });

  it('does NOT flash for a player still on the block who attracted bids', () => {
    const onBlock = { ...SOLD_PLAYER, status: 'current' };
    expect(fallbackSoldFlash(onBlock, { bid: 260000, team: 'Kochi Strikers' }, 7)).toBeNull();
  });

  it('returns null with no previous player', () => {
    expect(fallbackSoldFlash(null, { bid: 260000, team: 'Kochi Strikers' }, 7)).toBeNull();
  });

  it('converts a Google Drive photo URL', () => {
    const flash = fallbackSoldFlash(
      { ...SOLD_PLAYER, photo_url: 'https://drive.google.com/file/d/abc123XYZ/view' },
      null,
      null,
    );
    expect(flash.photoUrl).toContain('abc123XYZ');
    expect(flash.photoUrl).not.toContain('drive.google.com/file/d/');
  });
});
