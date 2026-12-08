import { Fragment } from "react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { Marquee } from "../components/site/Marquee";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { IMG } from "../lib/api";
const WHO = [{
  t: "League organisers",
  d: "Cricket and football premier leagues that want an auction night players and sponsors remember."
}, {
  t: "Tournament committees",
  d: "Club, district and community tournaments that need fair, transparent team selection."
}, {
  t: "Corporate & school leagues",
  d: "Company sports days and school championships that want a pro-level experience without a production crew."
}];
const VALUES = [{
  t: "Fair play",
  d: "Purse limits and squad rules are enforced by the software, so every franchise trusts the result.",
  c: "var(--volt)"
}, {
  t: "Broadcast polish",
  d: "Every screen is designed to look like a TV graphic, from player cards to the LED wall.",
  c: "var(--gold)"
}, {
  t: "Simple on the day",
  d: "One operator, one console. If you can use a laptop, you can run the auction.",
  c: "var(--crimson)"
}];
function About() {
  useSeo("About PowerAuction | Player Auction Software for Leagues & Tournaments", "Who PowerAuction serves and why we built broadcast-style auction software for cricket, football and league organisers.");
  return /*#__PURE__*/<Fragment>{/*#__PURE__*/<PageHero testId="about-hero" image={IMG.crowd} eyebrow="About PowerAuction" lines={[{
      text: "Big-league"
    }, {
      text: "auctions for",
      className: "stroke-text"
    }, {
      text: "every league.",
      className: "text-[var(--gold)]"
    }]} intro="Player auctions used to mean whiteboards, spreadsheets and arguments over who bid what. PowerAuction brings the energy of televised franchise auctions to every league, club and tournament." />}{/*#__PURE__*/<section className="mx-auto max-w-7xl px-5 py-24 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow>Who we serve</Eyebrow>}</Reveal>}{/*#__PURE__*/<div className="mt-10 grid gap-px bg-white/10 md:grid-cols-3">{WHO.map((w, i) => /*#__PURE__*/<Reveal delay={i * 0.08} className="bg-[#07090E]">{/*#__PURE__*/<div data-testid={`about-who-${i}`} className="h-full p-8">{/*#__PURE__*/<p className="font-mono-data text-xs text-[var(--volt)]">0{/*#__PURE__*/<span data-ve-dynamic="true" style={{
                display: "contents"
              }}>{i + 1}</span>}</p>}{/*#__PURE__*/<h2 className="mt-4 font-display text-3xl font-extrabold uppercase">{w.t}</h2>}{/*#__PURE__*/<p className="mt-3 text-slate-300">{w.d}</p>}</div>}</Reveal>)}</div>}</section>}{/*#__PURE__*/<Marquee testId="about-marquee" />}{/*#__PURE__*/<section className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-24 lg:grid-cols-2 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<div className="overflow-hidden clip-slant">{/*#__PURE__*/<img src={IMG.football} alt="Football league players on the pitch" className="aspect-[4/3] w-full object-cover" />}</div>}</Reveal>}{/*#__PURE__*/<div>{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow color="text-[var(--gold)]">What we stand for</Eyebrow>}{/*#__PURE__*/<h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl">Make auction day the best day of the season.</h2>}</Reveal>}{/*#__PURE__*/<div className="mt-10 space-y-6">{VALUES.map((v, i) => /*#__PURE__*/<Reveal delay={i * 0.08}>{/*#__PURE__*/<div className="border-l-4 pl-5" style={{
              borderColor: v.c
            }}>{/*#__PURE__*/<h3 className="font-display text-2xl font-extrabold uppercase">{v.t}</h3>}{/*#__PURE__*/<p className="mt-1 text-slate-300">{v.d}</p>}</div>}</Reveal>)}</div>}</div>}</section>}{/*#__PURE__*/<SignupBand />}</Fragment>;
}
export default About;
