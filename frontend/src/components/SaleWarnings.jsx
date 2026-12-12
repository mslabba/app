import React from 'react';
import {
  categoryMaxWarningMessage,
  safeBidExceededWarningMessage,
} from '@/lib/safeBidWarnings';

/**
 * Warning callouts for the Live control sale panel.
 *
 * Warnings only — Confirm sale still works; nothing here blocks.
 * Props: teamName, price (entered sale price), safeBid (single-team
 * max-safe-bid payload or null), categoryLimit (category_limit block
 * or null). Renders nothing when no warning applies.
 */
const SaleWarnings = ({ teamName, price, safeBid, categoryLimit }) => {
  const warnings = [
    categoryMaxWarningMessage(teamName, categoryLimit),
    safeBidExceededWarningMessage(price, teamName, safeBid),
  ].filter(Boolean);
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-2" role="alert">
      {warnings.map((warning) => (
        <div
          key={warning}
          className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200"
        >
          {warning}
        </div>
      ))}
    </div>
  );
};

export default SaleWarnings;
