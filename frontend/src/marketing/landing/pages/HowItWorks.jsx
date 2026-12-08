import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";
import { PageHero } from "../components/site/PageHero";
import { Eyebrow, Reveal } from "../components/site/Reveal";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { PHASES, LIFECYCLE } from "../lib/howItWorks";

// Workflow content carried over faithfully from the old HowItWorksPage.




function HowItWorks() {
  useSeo(
    "How It Works — PowerAuction",
    "From the first registration link to the last sold player — a single path for organizers, players, and team owners."
  );
  return (
    <Fragment>
      <PageHero
        testId="how-it-works-hero"
        eyebrow="Workflow"
        lines={[
          { text: "How PowerAuction runs" },
          { text: "an auction.", className: "text-[var(--volt)]" },
        ]}
        intro="From the first registration link to the last sold player — a single path for organizers, players, and team owners."
      />
      <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
        <Reveal>
          <Eyebrow color="text-[var(--gold)]">Lifecycle</Eyebrow>
          <h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">
            Thirteen stages. Zero spreadsheet handoffs.
          </h2>
        </Reveal>
        <ol className="mt-12 grid gap-px bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {LIFECYCLE.map((step, i) => (
            <Reveal key={step} delay={(i % 4) * 0.05}>
              <li
                data-testid={`lifecycle-step-${i + 1}`}
                className="flex items-center gap-4 bg-[#0A0D14] p-5"
              >
                <span className="font-display text-4xl font-black italic text-[var(--volt)]">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="font-display text-xl font-bold uppercase tracking-wide">
                  {step}
                </span>
              </li>
            </Reveal>
          ))}
        </ol>
      </section>
      <section className="mx-auto max-w-7xl space-y-16 px-5 pb-20 lg:px-8">
        {PHASES.map((p, idx) => (
          <Reveal key={p.phase}>
            <div
              data-testid={`how-it-works-phase-${idx + 1}`}
              className="grid gap-8 border border-white/10 bg-[#0D111A] p-8 lg:grid-cols-[220px_1fr] lg:p-12"
            >
              <div>
                <p className="font-mono-data text-xs uppercase tracking-[0.25em] text-[var(--gold)]">
                  {p.phase}
                </p>
                <p className="mt-6 font-display text-8xl font-black italic leading-none text-white/10">
                  {String(idx + 1).padStart(2, "0")}
                </p>
              </div>
              <div>
                <h2 className="font-display text-4xl font-extrabold uppercase leading-none sm:text-5xl">
                  {p.title}
                </h2>
                <ul className="mt-8 space-y-3">
                  {p.steps.map((s) => (
                    <li key={s} className="flex items-start gap-3 text-slate-200">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--lime)]" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        ))}
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-24 text-center lg:px-8">
        <Reveal>
          <h2 className="font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">
            Ready to walk through it live?
          </h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-slate-300">
            We’ll map PowerAuction to your league format and auction rules.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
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
              View features <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </Reveal>
      </section>
      <SignupBand />
    </Fragment>
  );
}

export default HowItWorks;
