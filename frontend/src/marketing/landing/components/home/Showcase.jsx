import { Eyebrow, Reveal } from "../site/Reveal";
import { motion } from "framer-motion";
import { PlayerCards } from "./PlayerCards";
import { LiveBidding } from "./LiveBidding";
import { LedWall } from "./LedWall";
import { useState } from "react";
const TABS = [{
  id: "cards",
  label: "Player Cards",
  n: "01",
  desc: "Broadcast-style cards with photo, role, stats, category and base price for every player in your pool.",
  C: PlayerCards
}, {
  id: "bidding",
  label: "Live Bidding",
  n: "02",
  desc: "Real-time bids, purse checks and a hammer that updates every screen instantly. Try it below.",
  C: LiveBidding
}, {
  id: "led",
  label: "LED Wall",
  n: "03",
  desc: "A full-screen stage view built to be read from the back row, with a live purse ticker.",
  C: LedWall
}];
const Showcase = () => {
  const [tab, setTab] = useState("cards");
  const active = TABS.find(t => t.id === tab);
  return /*#__PURE__*/<section data-testid="product-showcase" className="relative py-24 lg:py-36">{/*#__PURE__*/<div className="mx-auto max-w-7xl px-5 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow>Product showcase</Eyebrow>}{/*#__PURE__*/<h2 className="mt-5 max-w-4xl font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">Built for the {/*#__PURE__*/<span className="text-[var(--gold)]">hammer moment.</span>}</h2>}</Reveal>}{/*#__PURE__*/<div role="tablist" className="mt-12 grid grid-cols-3 border-b border-white/10">{TABS.map(t => /*#__PURE__*/<button role="tab" aria-selected={tab === t.id} data-testid={`showcase-tab-${t.id}`} onClick={() => setTab(t.id)} className={`relative px-2 pb-4 text-left transition-colors duration-300 ${tab === t.id ? "text-white" : "text-slate-400 hover:text-slate-200"}`}>{/*#__PURE__*/<span className="block font-mono-data text-xs text-[var(--volt)]">{t.n}</span>}{/*#__PURE__*/<span className="block whitespace-nowrap font-display text-base font-extrabold uppercase sm:text-3xl">{t.label}</span>}{tab === t.id && /*#__PURE__*/<motion.span layoutId="tab-bar" className="absolute -bottom-px left-0 h-1 w-full bg-[var(--volt)]" />}</button>)}</div>}{/*#__PURE__*/<p className="mt-6 max-w-2xl text-base text-slate-300 md:text-lg">{active.desc}</p>}{/*#__PURE__*/<motion.div initial={{
        opacity: 0,
        y: 24
      }} animate={{
        opacity: 1,
        y: 0
      }} transition={{
        duration: 0.6,
        ease: [0.16, 1, 0.3, 1]
      }} className="mt-10">{/*#__PURE__*/<active.C />}</motion.div>}</div>}</section>;
};
export { Showcase };
