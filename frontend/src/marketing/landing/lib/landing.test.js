import { API, PHONE, PHONE_TEL, EMAIL, IMG } from './api';
import { POSTS, getPost } from './blog';
import { FAQS } from './faq';
import { SERVICES } from './services';
import { PLANS } from './pricing';
import { GROUPS } from './features';
import { PHASES, LIFECYCLE } from './howItWorks';
import { SPORTS } from './sports';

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

describe('landing registration payments', () => {
  it('answers the registration-fee question in the FAQ', () => {
    const entry = FAQS.find(([q]) => /registration fee/i.test(q));
    expect(entry).toBeTruthy();
    expect(entry[1]).toMatch(/optional registration fee/);
    expect(entry[1]).toMatch(/payment gateway/);
    expect(entry[1]).toMatch(/paid or pending/);
  });

  it('lists registration & payments as a service', () => {
    const service = SERVICES.find((s) => /payments/i.test(s.t));
    expect(service).toBeTruthy();
    expect(service.d).toMatch(/payment gateway/);
    expect(service.d).toMatch(/paid vs pending/);
  });
});

describe('landing pricing', () => {
  it('carries the League and Series plans, both Custom', () => {
    expect(PLANS.map((p) => p.name)).toEqual(['League', 'Series']);
    PLANS.forEach((p) => {
      expect(p.price).toBe('Custom');
      expect(p.features.length).toBeGreaterThan(0);
    });
    expect(PLANS.find((p) => p.name === 'League').features).toContain(
      'Player registration & payments'
    );
    expect(PLANS.find((p) => p.name === 'Series').featured).toBe(true);
  });
});

describe('landing ported pages', () => {
  it('carries the six feature groups including registration & payments', () => {
    expect(GROUPS).toHaveLength(6);
    expect(GROUPS.map((g) => g.title)).toContain('Registration & payments');
    const payments = GROUPS.find((g) => g.title === 'Registration & payments');
    expect(payments.items).toContain('Optional registration fees');
    expect(payments.items).toContain('Payment status tracking');
  });

  it('carries the three workflow phases and thirteen lifecycle stages', () => {
    expect(PHASES).toHaveLength(3);
    expect(LIFECYCLE).toHaveLength(13);
    expect(PHASES[0].steps).toContain(
      'Collect optional registration fees through the payment gateway'
    );
  });

  it('carries the six sports', () => {
    expect(SPORTS).toHaveLength(6);
    expect(SPORTS.map((s) => s.name)).toEqual([
      'Cricket',
      'Football',
      'Futsal',
      'Basketball',
      'Volleyball',
      'Other formats',
    ]);
  });
});
