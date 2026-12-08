// Workflow content carried over faithfully from the old HowItWorksPage.
// Kept in lib/ (like blog.js) so tests can import the data without
// pulling in page components.
const LIFECYCLE = [
  "Create auction",
  "Invite players",
  "Registration",
  "Payment",
  "Player review",
  "Categorize",
  "Create teams",
  "Allocate purse",
  "Add sponsors",
  "Start auction",
  "Live bidding",
  "Team allocation",
  "Analytics",
];

const PHASES = [
  {
    phase: "01 · Setup",
    title: "Create the auction and open the gates",
    steps: [
      "Create a league / auction event with your rules",
      "Configure categories, squad rules, and base prices",
      "Publish a player registration form and share the link",
      "Collect optional registration fees through the payment gateway",
      "Review, approve, and categorize registered players",
      "Create teams, assign owners, allocate purses, add sponsors",
    ],
  },
  {
    phase: "02 · Live",
    title: "Run the auction room",
    steps: [
      "Start the live auction from the operator console",
      "Select the next player (including spin / random selection)",
      "Display the professional player card and statistics",
      "Accept bids with countdown and clear highest-bidder state",
      "Team owners bid safely with purse visibility",
      "Sold players update squads and remaining budgets instantly",
    ],
  },
  {
    phase: "03 · After",
    title: "Close with full visibility",
    steps: [
      "Review sold and unsold players",
      "Inspect each team’s final squad and spend",
      "Use analytics for average prices, totals, and comparisons",
      "Share outcomes with organizers and franchises",
    ],
  },
];

export { PHASES, LIFECYCLE };
