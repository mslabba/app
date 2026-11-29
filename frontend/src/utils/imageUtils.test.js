import {
  convertGoogleDriveUrl,
  optimizeCloudinaryUrl,
  getSharpPhotoUrl,
} from './imageUtils';

const DRIVE_ID = '1AbC2dEfGhIjKlMnOpQrStUvWxYz';
const DRIVE_URL = `https://drive.google.com/file/d/${DRIVE_ID}/view?usp=sharing`;
const CLOUDINARY_URL =
  'https://res.cloudinary.com/drok5rkeb/image/upload/v1764000000/auction_players/sanjay.jpg';

describe('imageUtils — board-size photos', () => {
  it('serves Drive photos at w1200, not w400 (a 400px source upscales soft on the full-screen board)', () => {
    expect(convertGoogleDriveUrl(DRIVE_URL)).toBe(
      `https://lh3.googleusercontent.com/d/${DRIVE_ID}=w1200`
    );
  });

  it('leaves non-Drive URLs alone', () => {
    expect(convertGoogleDriveUrl(CLOUDINARY_URL)).toBe(CLOUDINARY_URL);
    expect(convertGoogleDriveUrl(null)).toBe(null);
  });

  it('sizes a plain Cloudinary upload URL for the board', () => {
    expect(optimizeCloudinaryUrl(CLOUDINARY_URL)).toBe(
      'https://res.cloudinary.com/drok5rkeb/image/upload/w_1200,c_limit,q_auto,f_auto/v1764000000/auction_players/sanjay.jpg'
    );
  });

  it('does not double-transform a Cloudinary URL that already has one', () => {
    const transformed =
      'https://res.cloudinary.com/drok5rkeb/image/upload/w_500/v1764000000/auction_players/sanjay.jpg';
    expect(optimizeCloudinaryUrl(transformed)).toBe(transformed);
  });

  it('leaves non-Cloudinary URLs alone', () => {
    expect(optimizeCloudinaryUrl('https://example.com/photo.jpg')).toBe(
      'https://example.com/photo.jpg'
    );
  });

  it('getSharpPhotoUrl dispatches by host (board size: w1600)', () => {
    expect(getSharpPhotoUrl(DRIVE_URL)).toBe(
      `https://lh3.googleusercontent.com/d/${DRIVE_ID}=w1600`
    );
    expect(getSharpPhotoUrl(CLOUDINARY_URL)).toContain('w_1600,c_limit,q_auto,f_auto');
    expect(getSharpPhotoUrl('https://example.com/photo.jpg')).toBe(
      'https://example.com/photo.jpg'
    );
    expect(getSharpPhotoUrl(null)).toBe(null);
  });
});
