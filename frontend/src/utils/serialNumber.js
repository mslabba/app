/**
 * Stored player serial numbers (issue #91).
 *
 * Serials are stored as integers on the player and displayed zero-padded
 * to three digits, matching the player-card template ("027"). Returns
 * null for players that have no serial yet (created before the backfill).
 */
export function formatSerialNumber(serialNumber) {
  if (
    serialNumber === null ||
    serialNumber === undefined ||
    serialNumber === ""
  ) {
    return null;
  }
  const n = Number(serialNumber);
  if (!Number.isFinite(n)) {
    return null;
  }
  return String(Math.trunc(n)).padStart(3, "0");
}

/** "Player 027" label for a stored serial, or null when there is none. */
export function formatSerialLabel(serialNumber) {
  const formatted = formatSerialNumber(serialNumber);
  return formatted === null ? null : `Player ${formatted}`;
}
