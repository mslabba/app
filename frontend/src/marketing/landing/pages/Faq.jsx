import { Fragment } from "react";
import { PageHero } from "../components/site/PageHero";
import { Reveal } from "../components/site/Reveal";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../components/ui/accordion";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { FAQS } from "../lib/faq";
function Faq() {
  useSeo("FAQ | PowerAuction Player Auction Software Questions Answered", "Answers to common questions about running cricket and football player auctions with PowerAuction.");
  return /*#__PURE__*/<Fragment>{/*#__PURE__*/<PageHero testId="faq-hero" eyebrow="FAQ" lines={[{
      text: "Questions,"
    }, {
      text: "answered.",
      className: "text-[var(--volt)]"
    }]} />}{/*#__PURE__*/<section className="mx-auto max-w-4xl px-5 py-20 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Accordion type="single" collapsible={true} data-testid="faq-accordion">{FAQS.map(([q, a], i) => /*#__PURE__*/<AccordionItem value={`q${i}`} className="border-white/10">{/*#__PURE__*/<AccordionTrigger data-testid={`faq-question-${i}`} className="py-6 text-left font-display text-2xl font-extrabold uppercase hover:text-[var(--volt)] hover:no-underline">{q}</AccordionTrigger>}{/*#__PURE__*/<AccordionContent className="pb-6 text-base leading-relaxed text-slate-300">{a}</AccordionContent>}</AccordionItem>)}</Accordion>}</Reveal>}</section>}{/*#__PURE__*/<SignupBand title="Still deciding? Start free." />}</Fragment>;
}
export default Faq;
