/**
 * Convert Google Drive sharing links to direct image URLs that work in <img> tags
 * @param {string} url - Original URL (Google Drive link or direct URL)
 * @param {string} size - Requested width (default w1200: the card photo slot
 *   is ~600px+ wide on a full-screen board, so a 400px source upscales soft)
 * @returns {string} - Converted URL or original if not a Google Drive link
 */
export const convertGoogleDriveUrl = (url, size = 'w1200') => {
  if (!url || typeof url !== 'string') {
    return url;
  }

  // If it's not a Google Drive link, return as is
  if (!url.toLowerCase().includes('drive.google.com')) {
    return url;
  }

  // Extract file ID from various Google Drive URL formats
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?id=([a-zA-Z0-9_-]+)/,
    /id=([a-zA-Z0-9_-]+)/
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      const fileId = match[1];
      // Use lh3.googleusercontent.com format for better CORS compatibility
      // This format works better with cross-origin requests than thumbnail API
      // (Google never serves wider than the original, so a big size is safe.)
      return `https://lh3.googleusercontent.com/d/${fileId}=${size}`;
    }
  }

  return url;
};

/**
 * Request a Cloudinary image at a display-ready size.
 * Inserts `w_<width>,c_limit,q_auto,f_auto` after `/upload/` — but only
 * for plain upload URLs (version directly after /upload/). A URL that
 * already carries a transformation is left alone, and `c_limit` means a
 * small original is never upscaled beyond its own resolution.
 * @param {string} url - Cloudinary URL (or any URL; non-Cloudinary is returned as-is)
 * @param {number} width - Target width in px (default 1200: the card photo
 *   slot is ~600px+ wide on a full-screen board)
 * @returns {string} - Sized URL or the original
 */
export const optimizeCloudinaryUrl = (url, width = 1200) => {
  if (!url || typeof url !== 'string') {
    return url;
  }
  if (!url.includes('res.cloudinary.com')) {
    return url;
  }
  const marker = '/image/upload/v';
  const idx = url.indexOf(marker);
  if (idx === -1) {
    return url;
  }
  const insertAt = idx + '/image/upload/'.length;
  return `${url.slice(0, insertAt)}w_${width},c_limit,q_auto,f_auto/${url.slice(insertAt)}`;
};

/**
 * Best-size photo URL for the player card on a big board.
 * Google Drive photos are served at w1600 and Cloudinary photos at
 * w_1600 — the card's photo slot is ~600px+ wide on a full-screen board,
 * and the old w400 / untransformed sources upscaled soft. Neither host
 * serves wider than the original, so a big size never invents detail —
 * it just stops throwing the original's detail away. If the uploaded
 * photo itself is small, no size can sharpen it; re-upload a bigger one.
 * @param {string} url - Original photo URL
 * @returns {string} - Display-ready URL or the original
 */
export const getSharpPhotoUrl = (url) => {
  if (!url || typeof url !== 'string') {
    return url;
  }
  if (url.toLowerCase().includes('drive.google.com')) {
    return convertGoogleDriveUrl(url, 'w1600');
  }
  if (url.includes('res.cloudinary.com')) {
    return optimizeCloudinaryUrl(url, 1600);
  }
  return url;
};

/**
 * Get all possible Google Drive URL formats for an image
 * Useful for fallback attempts when one format doesn't work
 * @param {string} url - Original URL
 * @returns {array} - Array of alternative URLs to try
 */
export const getGoogleDriveAlternativeUrls = (url) => {
  if (!url || typeof url !== 'string') {
    return [url];
  }

  // Extract file ID
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?id=([a-zA-Z0-9_-]+)/,
    /id=([a-zA-Z0-9_-]+)/
  ];

  let fileId = null;
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      fileId = match[1];
      break;
    }
  }

  if (!fileId) {
    return [url];
  }

  // Return multiple URL formats to try as fallbacks
  // Ordered by CORS-friendliness
  return [
    `https://lh3.googleusercontent.com/d/${fileId}=w1200`,
    `https://lh3.googleusercontent.com/d/${fileId}`,
    `https://drive.google.com/uc?export=view&id=${fileId}`,
    `https://drive.google.com/thumbnail?id=${fileId}&sz=w1200`,
  ];
};

/**
 * Get optimized Google Drive thumbnail URL with custom size
 * @param {string} url - Original URL
 * @param {string} size - Thumbnail size (w200, w400, w800, etc.)
 * @returns {string} - Converted URL
 */
export const getGoogleDriveThumbnail = (url, size = 'w1200') => {
  if (!url || typeof url !== 'string') {
    return url;
  }

  // If it's not a Google Drive link, return as is
  if (!url.toLowerCase().includes('drive.google.com')) {
    return url;
  }

  // Extract file ID
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?id=([a-zA-Z0-9_-]+)/,
    /id=([a-zA-Z0-9_-]+)/
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      const fileId = match[1];
      return `https://drive.google.com/thumbnail?id=${fileId}&sz=${size}`;
    }
  }

  return url;
};

/**
 * Component wrapper for img tag with Google Drive URL conversion
 * Usage: <PlayerImage src={player.photo_url} alt={player.name} className="..." />
 */
export const PlayerImage = ({ src, alt, className, ...props }) => {
  const convertedSrc = convertGoogleDriveUrl(src);

  return (
    <img
      src={convertedSrc}
      alt={alt}
      className={className}
      onError={(e) => {
        // Fallback to a placeholder if image fails to load
        e.target.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iI2UwZTBlMCIvPjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LXNpemU9IjE0IiBmaWxsPSIjOTk5IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBkeT0iLjNlbSI+Tm8gSW1hZ2U8L3RleHQ+PC9zdmc+';
      }}
      {...props}
    />
  );
};
