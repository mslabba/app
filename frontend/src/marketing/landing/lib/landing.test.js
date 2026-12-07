import { API, PHONE, PHONE_TEL, EMAIL, IMG } from './api';
import { POSTS, getPost } from './blog';

describe('landing contact details', () => {
  it('uses the real email and phone, never the snapshot placeholders', () => {
    expect(EMAIL).toBe('powerauction@inraylabs.com');
    expect(PHONE).toBe('+91 9947702294');
    expect(PHONE_TEL).toBe('+919947702294');
    expect(EMAIL).not.toMatch(/gmail\.com|my@email/);
    expect(PHONE).not.toContain('9037138030');
  });

  it('points at the real backend API', () => {
    expect(API).toMatch(/\/api$/);
  });

  it('uses bundled landing images', () => {
    expect(Object.keys(IMG).length).toBeGreaterThan(0);
    Object.values(IMG).forEach((src) => {
      expect(src.startsWith('/landing/images/')).toBe(true);
    });
  });
});

describe('landing blog data', () => {
  it('has three articles with covers and bodies', () => {
    expect(POSTS).toHaveLength(3);
    POSTS.forEach((p) => {
      expect(p.slug).toBeTruthy();
      expect(p.title).toBeTruthy();
      expect(p.cover.startsWith('/landing/images/')).toBe(true);
      expect(Array.isArray(p.body) && p.body.length).toBeGreaterThan(0);
      p.body.forEach((b) => {
        expect(['p', 'h2']).toContain(b.type);
        expect(b.text).toBeTruthy();
      });
    });
  });

  it('finds a post by slug', () => {
    expect(getPost('how-to-run-a-cricket-player-auction').title).toMatch(
      /Cricket Player Auction/
    );
    expect(getPost('no-such-slug')).toBeNull();
  });
});
