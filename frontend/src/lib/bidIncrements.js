/**
 * Operator-bidding increment rules (issue #94).
 *
 * Client-side mirror of backend/utils/bid_increments.py — same format,
 * same semantics. The server is the authority (organizer-place computes
 * the rule amount when no amount is sent); this copy only lets the
 * operator panel show the next amount instantly.
 *
 * Tier format: [{ up_to: 50000, increment: 5000 }, ..., { up_to: null,
 * increment: 20000 }]. A tier applies while the current bid is strictly
 * below its `up_to`; the last tier is open-ended. The first bid of a lot
 * is the player's base price.
 */

// Default ladder from issue #94: +5k until 50k, +10k until 100k, +20k after.
export const DEFAULT_BID_INCREMENT_TIERS = [
  { up_to: 50000, increment: 5000 },
  { up_to: 100000, increment: 10000 },
  { up_to: null, increment: 20000 },
];

const asPositiveInt = (value) => {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
};

export function normalizeTiers(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t }));
  }
  const tiers = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      return DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t }));
    }
    const increment = asPositiveInt(entry.increment);
    if (increment === null) return DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t }));
    if (entry.up_to === null || entry.up_to === undefined) {
      tiers.push({ up_to: null, increment });
    } else {
      const upTo = asPositiveInt(entry.up_to);
      if (upTo === null) return DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t }));
      tiers.push({ up_to: upTo, increment });
    }
  }
  try {
    validateTiers(tiers);
  } catch {
    return DEFAULT_BID_INCREMENT_TIERS.map((t) => ({ ...t }));
  }
  return tiers;
}

export function validateTiers(tiers) {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    throw new Error('Bid increment tiers must be a non-empty list');
  }
  let prevUpTo = null;
  tiers.forEach((tier, i) => {
    if (!tier || typeof tier !== 'object') throw new Error(`Tier ${i} must be an object`);
    if (!Number.isInteger(tier.increment) || tier.increment <= 0) {
      throw new Error(`Tier ${i} increment must be a positive integer`);
    }
    if (tier.up_to === null || tier.up_to === undefined) {
      if (i !== tiers.length - 1) {
        throw new Error('Only the last tier may be open-ended (up_to null)');
      }
    } else {
      if (!Number.isInteger(tier.up_to) || tier.up_to <= 0) {
        throw new Error(`Tier ${i} up_to must be a positive integer or null`);
      }
      if (prevUpTo !== null && tier.up_to <= prevUpTo) {
        throw new Error('Tier up_to values must be strictly increasing');
      }
      prevUpTo = tier.up_to;
    }
  });
  if (tiers[tiers.length - 1].up_to !== null && tiers[tiers.length - 1].up_to !== undefined) {
    throw new Error('The last tier must be open-ended (up_to null)');
  }
}

export function incrementFor(currentBid, tiers) {
  const normalized = normalizeTiers(tiers);
  for (const tier of normalized) {
    if (tier.up_to === null || tier.up_to === undefined || currentBid < tier.up_to) {
      return tier.increment;
    }
  }
  return normalized[normalized.length - 1].increment;
}

/** Next bid amount for a lot: base price when no bid yet, else current + tier increment. */
export function nextBidAmount(currentBid, basePrice, tiers) {
  if (!basePrice || Number(basePrice) <= 0) {
    throw new Error('Base price must be a positive integer');
  }
  if (currentBid === null || currentBid === undefined || Number(currentBid) <= 0) {
    return Number(basePrice);
  }
  return Number(currentBid) + incrementFor(Number(currentBid), tiers);
}
