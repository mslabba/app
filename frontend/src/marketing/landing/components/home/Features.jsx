import { Eyebrow, Reveal } from "../site/Reveal";
import { Gavel } from "lucide-react";
import { IMG } from "../../lib/api";
import { ShieldCheck } from "lucide-react";
import { Undo2 } from "lucide-react";
import { Users } from "lucide-react";
import { MonitorPlay } from "lucide-react";
import { FileSpreadsheet } from "lucide-react";
import { CreditCard } from "lucide-react";
import { Smartphone } from "lucide-react";
const STEPS = [{
  t: "Set up teams & purses",
  d: "Add franchises, logos, colours, purse limits and squad rules."
}, {
  t: "Register players",
  d: "Import a spreadsheet or share a registration link. Set categories and base prices."
}, {
  t: "Run auction day",
  d: "Operator console, live bids and LED wall, all in sync on any screen."
}, {
  t: "Export squads",
  d: "Final squads, spend per team and unsold players, ready the second you finish."
}];
const Steps = () => /*#__PURE__*/<section data-testid="how-it-works" className="relative border-y border-white/10 bg-[#0A0D14] py-24 lg:py-32">{/*#__PURE__*/<div className="mx-auto max-w-7xl px-5 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow color="text-[var(--gold)]">How organisers use it</Eyebrow>}{/*#__PURE__*/<h2 className="mt-5 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">Four steps to auction night.</h2>}</Reveal>}{/*#__PURE__*/<ol className="mt-16 grid gap-px bg-white/10 sm:grid-cols-2 lg:grid-cols-4">{STEPS.map((s, i) => /*#__PURE__*/<li data-testid={`step-${i + 1}`} className="group bg-[#0A0D14] p-7 transition-colors duration-500 hover:bg-[#121826]">{/*#__PURE__*/<Reveal delay={i * 0.08}>{/*#__PURE__*/<p className="stroke-text font-display text-8xl font-black italic leading-none transition-colors duration-500 group-hover:text-[var(--volt)]">0{/*#__PURE__*/<span data-ve-dynamic="true" style={{
              display: "contents"
            }}>{i + 1}</span>}</p>}{/*#__PURE__*/<h3 className="mt-6 font-display text-2xl font-extrabold uppercase">{s.t}</h3>}{/*#__PURE__*/<p className="mt-2 text-sm leading-relaxed text-slate-400">{s.d}</p>}</Reveal>}</li>)}</ol>}</div>}</section>;
const Tile = ({
  icon: I,
  title,
  text,
  className = "",
  accent = "var(--volt)",
  testId,
  children
}) => /*#__PURE__*/<Reveal className={className}>{/*#__PURE__*/<div data-testid={testId} className="group relative flex h-full flex-col overflow-hidden border border-white/10 bg-[#0D111A] p-7 transition-[border-color,transform] duration-500 hover:-translate-y-1 hover:border-white/25">{children}{/*#__PURE__*/<I className="relative h-8 w-8" style={{
      color: accent
    }} />}{/*#__PURE__*/<h3 className="relative mt-auto pt-10 font-display text-3xl font-extrabold uppercase leading-none">{title}</h3>}{/*#__PURE__*/<p className="relative mt-3 text-sm leading-relaxed text-slate-300">{text}</p>}</div>}</Reveal>;
const Bento = () => /*#__PURE__*/<section data-testid="features-bento" className="py-24 lg:py-36">{/*#__PURE__*/<div className="mx-auto max-w-7xl px-5 lg:px-8">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<Eyebrow>Everything on one console</Eyebrow>}{/*#__PURE__*/<h2 className="mt-5 max-w-3xl font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-7xl">No whiteboards. {/*#__PURE__*/<span className="text-[var(--volt)]">No disputes.</span>}</h2>}</Reveal>}{/*#__PURE__*/<div className="mt-14 grid auto-rows-[minmax(240px,auto)] gap-4 md:grid-cols-3">{/*#__PURE__*/<Tile testId="bento-live" className="md:col-span-2 md:row-span-2" icon={Gavel} accent="var(--gold)" title="Live bidding engine" text="Every bid, purse and squad count updates across the operator console, team view and LED wall at the same time.">{/*#__PURE__*/<img src={IMG.arena} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30 transition-transform duration-700 group-hover:scale-105" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-t from-[#0D111A] via-[#0D111A]/70 to-transparent" />}</Tile>}{/*#__PURE__*/<Tile testId="bento-purse" icon={ShieldCheck} title="Purse guard" text="Blocks bids a team can't afford or that would break squad rules." />}{/*#__PURE__*/<Tile testId="bento-undo" icon={Undo2} accent="var(--crimson)" title="One-tap undo" text="Fix a mistaken bid without stopping the room." />}{/*#__PURE__*/<Tile testId="bento-teams" icon={Users} title="Team & player pools" text="Categories, base prices and increments per sport." />}{/*#__PURE__*/<Tile testId="bento-led" icon={MonitorPlay} accent="var(--gold)" title="LED & stream view" text="Full-screen stage output for walls and projectors." />}{/*#__PURE__*/<Tile testId="bento-export" icon={FileSpreadsheet} accent="var(--lime)" title="Instant export" text="Squad sheets the moment the last hammer falls." />}{/*#__PURE__*/<Tile testId="bento-payments" icon={CreditCard} accent="var(--gold)" title="Registration payments" text="Optional registration fees via the payment gateway — paid vs pending tracked in one place." />}{/*#__PURE__*/<Tile testId="bento-mobile" className="md:col-span-3" icon={Smartphone} title="Runs from any device" text="Operate from a laptop, show on any screen, and let team owners follow on their phones." />}</div>}</div>}</section>;
export { Bento };
export { STEPS };
export { Steps };
