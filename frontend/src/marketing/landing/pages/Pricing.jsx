import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { PLANS } from "../lib/pricing";

// Plans carried over faithfully from the old PricingPage — same names,
// blurbs, prices and features. Pricing is custom / tailored; there is no
// invented public price list.


function Pricing() {
  useSeo(
    "Pricing — PowerAuction",
    "PowerAuction is scoped to your event size, sports, and operational needs. Book a demo for a clear proposal — no invented public price list."
  );
  return (
    <Fragment>
      <PageHero
        testId="pricing-hero"
        eyebrow="Pricing"
        lines={[
          { text: "Pricing that matches" },
          { text: "your league.", className: "text-[var(--volt)]" },
        ]}
        intro="PowerAuction is scoped to your event size, sports, and operational needs. Book a demo for a clear proposal — no invented public price list."
      />
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
        <div className="grid gap-6 md:grid-cols-2">
          {PLANS.map((plan, i) => (
            <Reveal key={plan.name} delay={i * 0.08}>
              <article
                data-testid={`pricing-plan-${plan.name.toLowerCase()}`}
                className={`flex h-full flex-col border bg-[#0D111A] p-8 ${
                  plan.featured
                    ? "border-[var(--gold)]"
                    : "border-white/10"
                }`}
              >
                {plan.featured && (
                  <span className="mb-4 self-start bg-[var(--gold)] px-3 py-1 font-mono-data text-xs font-bold uppercase tracking-widest text-[#07090E]">
                    Most popular for series
                  </span>
                )}
                <h2 className="font-display text-4xl font-extrabold uppercase leading-none">
                  {plan.name}
                </h2>
                <p className="mt-3 text-slate-300">{plan.blurb}</p>
                <p className="mt-6 font-display text-6xl font-black uppercase italic leading-none">
                  {plan.price}
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  Tailored to your auction
                </p>
                <ul className="mt-8 space-y-3">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-3 text-slate-200">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--lime)]" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  to="/contact"
                  className={`mt-8 inline-flex w-full items-center justify-center gap-2 px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider transition-colors ${
                    plan.featured
                      ? "bg-[var(--gold)] text-[#07090E] hover:bg-[#ffc933]"
                      : "border border-white/20 text-white hover:border-[var(--volt)] hover:text-[var(--volt)]"
                  }`}
                >
                  {plan.cta} <ArrowRight className="h-5 w-5" />
                </Link>
              </article>
            </Reveal>
          ))}
        </div>
        <Reveal>
          <p className="mt-10 text-center text-sm text-slate-400">
            Need a one-off corporate tournament or a multi-city series? We’ll
            quote based on players, teams, and support level.
          </p>
        </Reveal>
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-24 lg:px-8">
        <Reveal>
          <Eyebrow color="text-[var(--gold)]">Get a proposal</Eyebrow>
          <h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">
            Get a proposal for your next auction
          </h2>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 bg-[var(--gold)] px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] hover:bg-[#ffc933]"
            >
              Book a Demo <ArrowRight className="h-5 w-5" />
            </Link>
            <Link
              to="/features"
              className="inline-flex items-center gap-2 border border-white/20 px-6 py-4 font-display text-lg font-extrabold uppercase tracking-wider text-white hover:border-[var(--volt)] hover:text-[var(--volt)]"
            >
              See features <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </Reveal>
      </section>
      <SignupBand />
    </Fragment>
  );
}

export default Pricing;
