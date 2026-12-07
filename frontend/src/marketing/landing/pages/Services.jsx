import { Fragment } from "react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { SignupBand } from "../components/site/SignupBand";
import { Trophy } from "lucide-react";
import { CircleDot } from "lucide-react";
import { Swords } from "lucide-react";
import { MonitorPlay } from "lucide-react";
import { Radio } from "lucide-react";
import { Headphones } from "lucide-react";
import useSeo from "../hooks/useSeo";
import { IMG } from "../lib/api";
import { STEPS } from "../components/home/Features";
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
}];
function Services() {
  useSeo("Services | Cricket & Football Player Auction Software | PowerAuction", "How organisers use PowerAuction for cricket, football and league player auctions: setup, live bidding, LED displays and support.");
  return /*#__PURE__*/<Fragment>{/*#__PURE__*/<PageHero testId="services-hero" image={IMG.arena} eyebrow="Services" lines={[{
      text: "One console."
    }, {
      text: "Every sport.",
      className: "text-[var(--volt)]"
    }]} intro="Everything an organiser needs to plan, run and wrap up a player auction, configured for your sport and your rules." />}{/*#__PURE__*/<section className="mx-auto max-w-7xl px-5 py-24 lg:px-8">{/*#__PURE__*/<div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{SERVICES.map((s, i) => /*#__PURE__*/<Reveal delay={i % 3 * 0.08}>{/*#__PURE__*/<article data-testid={`service-card-${i}`} className="group h-full border border-white/10 bg-[#0D111A] p-8 transition-[border-color,transform] duration-500 hover:-translate-y-1" style={{
            "--c": s.c
          }}>{/*#__PURE__*/<s.i className="h-9 w-9 transition-transform duration-500 group-hover:scale-110" style={{
              color: s.c
            }} />}{/*#__PURE__*/<h2 className="mt-8 font-display text-3xl font-extrabold uppercase leading-none">{s.t}</h2>}{/*#__PURE__*/<p className="mt-3 text-slate-300">{s.d}</p>}</article>}</Reveal>)}</div>}</section>}{/*#__PURE__*/<section className="border-y border-white/10 bg-[#0A0D14] py-24">{/*#__PURE__*/<div className="mx-auto max-w-7xl px-5 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow color="text-[var(--gold)]">How organisers use it</Eyebrow>}{/*#__PURE__*/<h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">From signup to sold out.</h2>}</Reveal>}{/*#__PURE__*/<ol className="mt-14 space-y-px bg-white/10">{STEPS.map((s, i) => /*#__PURE__*/<Reveal delay={i * 0.06} className="bg-[#0A0D14]">{/*#__PURE__*/<li data-testid={`services-step-${i + 1}`} className="grid gap-4 py-8 md:grid-cols-[120px_1fr_1.4fr] md:items-baseline">{/*#__PURE__*/<span className="font-display text-6xl font-black italic text-[var(--volt)]">0{/*#__PURE__*/<span data-ve-dynamic="true" style={{
                  display: "contents"
                }}>{i + 1}</span>}</span>}{/*#__PURE__*/<h3 className="font-display text-3xl font-extrabold uppercase">{s.t}</h3>}{/*#__PURE__*/<p className="text-slate-300">{s.d}</p>}</li>}</Reveal>)}</ol>}</div>}</section>}{/*#__PURE__*/<SignupBand />}</Fragment>;
}
export default Services;
