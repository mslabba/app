/**
 * Purse rows for one team card on the Teams page: Total Budget, Spent,
 * Remaining, and the team's max safe bid next to its balance.
 *
 * `safeBid` is the team's max safe bid (remaining purse minus
 * base-price obligations for unfilled squad slots), or null when it
 * cannot be computed from real category data — then an em-dash is
 * shown, never a made-up number. Pure presentational, so it can be
 * asserted with renderToStaticMarkup like the other broadcast cards.
 */
const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);

const TeamPurseRows = ({ team, safeBid = null }) => (
  <div className="space-y-2">
    <div className="flex justify-between text-sm">
      <span className="text-white/60">Total Budget</span>
      <span className="text-white font-semibold">{formatCurrency(team.budget)}</span>
    </div>
    <div className="flex justify-between text-sm">
      <span className="text-white/60">Spent</span>
      <span className="text-red-400 font-semibold">{formatCurrency(team.spent)}</span>
    </div>
    <div className="flex justify-between text-sm">
      <span className="text-white/60">Remaining</span>
      <span className="text-green-400 font-semibold">{formatCurrency(team.remaining)}</span>
    </div>
    <div className="flex justify-between text-sm">
      <span className="text-white/60">Safe bid</span>
      <span className="text-white font-semibold">{safeBid == null ? '—' : formatCurrency(safeBid)}</span>
    </div>
    <div className="h-2 bg-white/20 rounded-full overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-red-500 to-amber-500"
        style={{ width: `${(team.spent / team.budget) * 100}%` }}
      />
    </div>
  </div>
);

export default TeamPurseRows;
