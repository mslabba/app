import { Trophy } from "lucide-react";
import { CircleDot } from "lucide-react";
import { Swords } from "lucide-react";
import { MonitorPlay } from "lucide-react";
import { Radio } from "lucide-react";
import { Headphones } from "lucide-react";
import { CreditCard } from "lucide-react";

// Service cards, carried over from the old site plus the registration
// payments entry. Kept in lib/ (like blog.js) so tests can import the
// data without pulling in page components.
const SERVICES = [{
  i: Trophy,
  t: "Cricket auctions",
  d: "IPL-style categories, base prices, bid increments, overseas or icon-player limits and squad-size rules.",
  c: "var(--gold)"
}, {
  i: CircleDot,
  t: "Football auctions",
  d: "Position minimums, goalkeeper caps and reserve-purse rules for five-a-side to eleven-a-side leagues.",
  c: "var(--volt)"
}, {
  i: Swords,
  t: "Kabaddi, volleyball & more",
  d: "Configurable categories and limits for any team sport with a player draft.",
  c: "var(--crimson)"
}, {
  i: MonitorPlay,
  t: "LED wall & projector display",
  d: "A full-screen broadcast view with player cards, live bid and purse ticker for your stage.",
  c: "var(--gold)"
}, {
  i: Radio,
  t: "Live stream view",
  d: "A clean display output you can capture into your live stream.",
  c: "var(--volt)"
}, {
  i: Headphones,
  t: "Setup support",
  d: "Help importing players, configuring rules and rehearsing before auction day.",
  c: "var(--lime)"
}, {
  i: CreditCard,
  t: "Registration & payments",
  d: "Optional registration fees collected through the payment gateway in the registration flow, with paid vs pending status for every player.",
  c: "var(--gold)"
}];

export { SERVICES };
