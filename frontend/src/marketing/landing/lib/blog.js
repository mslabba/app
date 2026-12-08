// Blog articles for the PowerAuction landing site.
// Ported from the offline design snapshot (content/*.json); covers live in /landing/images.
// No backend endpoint serves these — they are bundled with the site.

export const POSTS = [
  {
    "id": "6b16fdc0e55684327ee413a6",
    "slug": "how-to-run-a-cricket-player-auction",
    "title": "How to Run a Cricket Player Auction Your Franchises Will Talk About",
    "excerpt": "A step-by-step playbook for league organisers: base prices, categories, team purses and the auction-day run sheet.",
    "category": "Playbook",
    "read_minutes": 6,
    "published_at": "2026-11-18",
    "cover": "/landing/images/blog-cricket-auction.jpg",
    "body": [
      {
        "type": "p",
        "text": "A great auction feels like television: every player gets a moment, every bid lands on screen instantly, and every franchise owner trusts the numbers. Here is how organisers set that up with PowerAuction."
      },
      {
        "type": "h2",
        "text": "1. Set teams and purses first"
      },
      {
        "type": "p",
        "text": "Create each franchise with its logo, colours and total purse. Add squad-size limits and the minimum players per category so the system can block bids that would break the rules."
      },
      {
        "type": "h2",
        "text": "2. Register players with categories and base prices"
      },
      {
        "type": "p",
        "text": "Import players from a spreadsheet or share a registration link. Group them into categories such as Marquee, Batters, Bowlers and All-rounders, each with its own base price and bid increment."
      },
      {
        "type": "h2",
        "text": "3. Rehearse with a dry run"
      },
      {
        "type": "p",
        "text": "Run five players in test mode the day before. Check the LED wall output, the operator console and the team-owner view so nobody meets the software for the first time on stage."
      },
      {
        "type": "h2",
        "text": "4. Auction day"
      },
      {
        "type": "p",
        "text": "The auctioneer calls, the operator taps, and purses update everywhere in real time. When the hammer falls, the player card flips to SOLD on the big screen and the squad sheet updates."
      },
      {
        "type": "h2",
        "text": "5. Export squads instantly"
      },
      {
        "type": "p",
        "text": "Download final squads, spend per team and unsold lists the moment the last player goes. Share them before guests have left the venue."
      }
    ]
  },
  {
    "id": "6b16fdc0e55684327ee413a8",
    "slug": "led-wall-auction-display-guide",
    "title": "LED Wall Displays for Sports Auctions: A Practical Setup Guide",
    "excerpt": "Resolution, layout and venue tips for putting your player cards and live bids on the biggest screen in the room.",
    "category": "Production",
    "read_minutes": 5,
    "published_at": "2026-11-04",
    "cover": "/landing/images/blog-led-wall.jpg",
    "body": [
      {
        "type": "p",
        "text": "The LED wall is what your audience remembers. PowerAuction outputs a dedicated full-screen broadcast view built to be read from the back of a hall."
      },
      {
        "type": "h2",
        "text": "Pick the right output"
      },
      {
        "type": "p",
        "text": "Connect the display laptop over HDMI and open the LED view in full screen. Layouts adapt to 16:9 screens and wide stage walls."
      },
      {
        "type": "h2",
        "text": "Design for distance"
      },
      {
        "type": "p",
        "text": "Large player photos, bold current-bid figures and team colours do the work. Keep sponsor logos in the lower third so they never cover the bid."
      },
      {
        "type": "h2",
        "text": "Have a backup"
      },
      {
        "type": "p",
        "text": "Keep a second screen or projector ready with the same view open. Because the display only reads live data, switching takes seconds."
      }
    ]
  },
  {
    "id": "6b16fdc0e55684327ee413aa",
    "slug": "football-league-auction-squad-rules",
    "title": "Football League Auctions: Squad Rules That Keep Teams Balanced",
    "excerpt": "Positions, caps and reserve players: how to configure fair squad rules for five-a-side to full eleven-a-side leagues.",
    "category": "Football",
    "read_minutes": 4,
    "published_at": "2026-10-21",
    "cover": "/landing/images/blog-football-squad.jpg",
    "body": [
      {
        "type": "p",
        "text": "Football auctions need different guard-rails from cricket. Goalkeepers are scarce, and one team buying every striker ruins the season."
      },
      {
        "type": "h2",
        "text": "Position minimums"
      },
      {
        "type": "p",
        "text": "Set a minimum and maximum per position. The operator console warns when a bid would leave a team unable to complete a valid squad."
      },
      {
        "type": "h2",
        "text": "Keep money for the last picks"
      },
      {
        "type": "p",
        "text": "Reserve a minimum amount per remaining slot so teams cannot spend their entire purse early. The maximum allowed bid updates on screen live."
      }
    ]
  }
];

export function getPost(slug) {
  return POSTS.find((p) => p.slug === slug) || null;
}
