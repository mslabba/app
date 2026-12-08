// Plans carried over faithfully from the old PricingPage — same names,
// blurbs, prices and features. Pricing is custom / tailored; there is no
// invented public price list. Kept in lib/ (like blog.js) so tests can
// import the data without pulling in page components.
const PLANS = [
  {
    name: "League",
    blurb: "For organizers running a single tournament or season auction.",
    price: "Custom",
    cta: "Talk to us",
    featured: false,
    features: [
      "One auction event setup",
      "Player registration & payments",
      "Team & purse management",
      "Live auction & safe bidding",
      "Team owner dashboards",
      "Core analytics",
      "Email support",
    ],
  },
  {
    name: "Series",
    blurb: "For federations and operators running multiple events or sports.",
    price: "Custom",
    cta: "Book a Demo",
    featured: true,
    features: [
      "Multiple events & sports",
      "Everything in League",
      "Advanced categories & sponsors",
      "Priority onboarding",
      "Operator training session",
      "Enhanced analytics",
      "Priority support",
    ],
  },
];

export { PLANS };
