// Real contact details, image map and API helpers for the PowerAuction
// landing pages.
//
// The offline design snapshot shipped placeholder contacts
// (luke.edwards05@gmail.com, my@email.com, 9037138030) — those must never
// appear anywhere. The values below are the real ones from the live site:
// powerauction@inraylabs.com and +91 9947702294.
//
// The contact/signup forms post to the REAL backend (POST /api/contact),
// the same endpoint the app's own contact page uses — never to the
// offline snapshot's local SQLite flow.
export const API = `${
  process.env.REACT_APP_BACKEND_URL ||
  'https://power-auction-app-production.up.railway.app'
}/api`;

export const PHONE = '+91 9947702294';
export const PHONE_TEL = '+919947702294';
export const EMAIL = 'powerauction@inraylabs.com';

export const IMG = {
  stadium: '/landing/images/stadium.jpg',
  arena: '/landing/images/arena.jpg',
  batter: '/landing/images/batter.jpg',
  allrounder: '/landing/images/allrounder.jpg',
  football: '/landing/images/football.jpg',
  crowd: '/landing/images/crowd.jpg',
};

export function formatApiError(detail) {
  if (detail == null) return 'Something went wrong. Please try again.';
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((e) => (e && e.msg ? e.msg : JSON.stringify(e))).join(' ');
  }
  return detail.msg ? detail.msg : String(detail);
}
