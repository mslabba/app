import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { SPORTS } from "../lib/sports";

// Sports content carried over faithfully from the old SportsPage.


const ADAPT_CHECKS = [
  "Custom registration fields per sport",
  "Configurable player categories",
  "Purse and squad rules that match your format",
  "Live bidding and owner dashboards for any league",
];

function Sports() {
  useSeo(
    "Sports Supported — PowerAuction",
    "PowerAuction is built around the auction lifecycle — not a single sport. Adapt forms, categories, and squad rules to your game."
  );
  return (
    <Fragment>
      <PageHero
        testId="sports-hero"
        eyebrow="Multi-sport"
        lines={[
          { text: "One auction platform." },
          { text: "Many sports.", className: "text-[var(--volt)]" },
        ]}
        intro="PowerAuction is built around the auction lifecycle — not a single sport. Adapt forms, categories, and squad rules to your game."
      />
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <Reveal>
            <Eyebrow color="text-[var(--gold)]">Adaptable workflow</Eyebrow>
            <h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl">
              Same operating system, sport-specific setup
            </h2>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-300">
              Registration fields, player categories, and team rules change
              with your league. The live auction flow stays familiar for
              operators.
            </p>
            <ul className="mt-8 space-y-3">
              {ADAPT_CHECKS.map((c) => (
                <li key={c} className="flex items-start gap-3 text-slate-200">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--lime)]" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.1}>
            <div className="overflow-hidden border border-white/10">
              <img
                src="/images/multi-sports.png"
                alt="Multi-sport athletes with auction technology interface"
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </div>
          </Reveal>
        </div>
      </section>
      <section className="border-y border-white/10 bg-[#0A0D14] py-20">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {SPORTS.map((s, i) => (
              <Reveal key={s.name} delay={(i % 3) * 0.08}>
                <article
                  data-testid={`sport-card-${i}`}
                  className="h-full border border-white/10 bg-[#0D111A] p-8"
                >
                  <h2 className="font-display text-3xl font-extrabold uppercase leading-none">
                    {s.name}
                  </h2>
                  <p className="mt-3 text-slate-300">{s.body}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-5 py-24 text-center lg:px-8">
        <Reveal>
          <h2 className="font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">
            Running a league we didn’t list?
          </h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-slate-300">
            Tell us your format — we’ll show how PowerAuction maps to it.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 bg-[var(--gold)] px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] hover:bg-[#ffc933]"
            >
              Book a Demo <ArrowRight className="h-5 w-5" />
            </Link>
            <Link
              to="/how-it-works"
              className="inline-flex items-center gap-2 border border-white/20 px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-white hover:border-[var(--volt)] hover:text-[var(--volt)]"
            >
              How it works <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </Reveal>
      </section>
      <SignupBand />
    </Fragment>
  );
}

export default Sports;
