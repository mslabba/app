import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { GROUPS } from "../lib/features";

// Feature groups carried over faithfully from the old FeaturesPage — same
// titles, items and destinations. The "Learn more" links point at the
// product pages (/player-registration, /team-management, /live-auction,
// /auction-dashboard), which are operational pages and stay as they are.


function Features() {
  useSeo(
    "Features — PowerAuction",
    "Every capability league organizers need to register players, build teams, run live bidding, and report results — without bolting tools together."
  );
  return (
    <Fragment>
      <PageHero
        testId="features-hero"
        eyebrow="Product features"
        lines={[
          { text: "The complete sports" },
          { text: "auction toolkit.", className: "text-[var(--volt)]" },
        ]}
        intro="Every capability league organizers need to register players, build teams, run live bidding, and report results — without bolting tools together."
      />
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
        <Reveal>
          <div className="flex flex-wrap justify-center gap-4">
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
        <div className="mt-16 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {GROUPS.map((g, i) => (
            <Reveal key={g.title} delay={(i % 3) * 0.08}>
              <article
                data-testid={`feature-group-${i}`}
                className="flex h-full flex-col border border-white/10 bg-[#0D111A] p-8"
              >
                <h2 className="font-display text-3xl font-extrabold uppercase leading-none">
                  {g.title}
                </h2>
                <ul className="mt-6 space-y-2.5">
                  {g.items.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-sm text-slate-300">
                      <span className="text-[var(--volt)]">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  to={g.to}
                  className="mt-6 inline-flex items-center gap-2 pt-2 font-display text-lg font-bold uppercase tracking-wider text-[var(--volt)] hover:text-white"
                >
                  Learn more <ArrowRight className="h-4 w-4" />
                </Link>
              </article>
            </Reveal>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-24 text-center lg:px-8">
        <Reveal>
          <Eyebrow color="text-[var(--gold)]">See it live</Eyebrow>
          <h2 className="mx-auto mt-5 max-w-3xl font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">
            See PowerAuction on your next league calendar
          </h2>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 bg-[var(--gold)] px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] hover:bg-[#ffc933]"
            >
              Book a Demo <ArrowRight className="h-5 w-5" />
            </Link>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 border border-white/20 px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-white hover:border-[var(--volt)] hover:text-[var(--volt)]"
            >
              Pricing <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </Reveal>
      </section>
      <SignupBand />
    </Fragment>
  );
}

export default Features;
