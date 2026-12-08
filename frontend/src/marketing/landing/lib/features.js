// Feature groups carried over faithfully from the old FeaturesPage — same
// titles, items and destinations. Kept in lib/ (like blog.js) so tests can
// import the data without pulling in page components.
const GROUPS = [
  {
    title: "Registration & payments",
    items: [
      "Public registration links",
      "Custom form fields per league",
      "WhatsApp, email, and social distribution",
      "Optional registration fees",
      "Payment status tracking",
      "Approval workflow",
    ],
    to: "/player-registration",
  },
  {
    title: "Players & categories",
    items: [
      "Central player database",
      "Search and filters",
      "Configurable categories",
      "Stats and profiles",
      "Payment and approval status",
      "Bulk-friendly management",
    ],
    to: "/features",
  },
  {
    title: "Teams & purses",
    items: [
      "Team creation and logos",
      "Owner assignment",
      "Purse allocation",
      "Squad size tracking",
      "Spend and remaining budget",
      "Sponsor association",
    ],
    to: "/team-management",
  },
  {
    title: "Live auction",
    items: [
      "Player cards with statistics",
      "Base price and current bid",
      "Countdown control",
      "Spin / random next player",
      "Safe bidding for owners",
      "Real-time team indicators",
    ],
    to: "/live-auction",
  },
  {
    title: "Owner & operator views",
    items: [
      "Secure team dashboard links",
      "Live purse and squad",
      "Organizer control room",
      "Auction status monitoring",
      "Sold player tracking",
      "Display-ready layouts",
    ],
    to: "/auction-dashboard",
  },
  {
    title: "Analytics & sponsors",
    items: [
      "Registration and bid metrics",
      "Team spending comparison",
      "Average and highest prices",
      "Sponsor logo management",
      "On-screen branding",
      "Post-event visibility",
    ],
    to: "/auction-dashboard",
  },
];

export { GROUPS };
