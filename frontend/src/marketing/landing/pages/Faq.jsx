import { Fragment } from "react";
import { PageHero } from "../components/site/PageHero";
import { Reveal } from "../components/site/Reveal";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../components/ui/accordion";
import { SignupBand } from "../components/site/SignupBand";
import useSeo from "../hooks/useSeo";
import { PHONE } from "../lib/api";
const FAQS = [["What is PowerAuction?", "PowerAuction is player auction software for sports leagues and tournaments. It manages teams, purses, player pools and live bidding, and shows everything on a broadcast-style display."], ["Which sports does it support?", "Cricket and football are fully supported, and organisers also use it for kabaddi, volleyball, badminton and other team sports. Categories, base prices and squad rules are configurable per sport."], ["Do I need special hardware for the LED wall?", "No. Connect any laptop to your LED wall, TV or projector over HDMI and open the full-screen display view."], ["Can team owners follow the auction on their phones?", "Yes. Team owners can follow bids, their remaining purse and their squad from any device."], ["What happens if the operator makes a mistake?", "The operator can undo the last bid or sale in one tap without stopping the auction."], ["How do I add players?", "Import a spreadsheet or share a registration link with players. You can then set categories and base prices."], ["How do I get started?", "Fill in the sign-up form with your league details. Our team will contact you to set up your auction."], ["How can I contact you?", `Call ${PHONE} or use the contact form on our Contact page.`]];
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
