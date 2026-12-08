import { IMG } from "../../lib/api";
const CARDS = [{
  img: IMG.batter,
  n: "#07",
  role: "Batter",
  cat: "Marquee",
  base: "₹5L",
  color: "#FFB800"
}, {
  img: IMG.allrounder,
  n: "#23",
  role: "All-rounder",
  cat: "Category A",
  base: "₹3L",
  color: "#00F0FF"
}, {
  img: IMG.football,
  n: "#10",
  role: "Forward",
  cat: "Football",
  base: "₹2L",
  color: "#FF3366"
}];
const PlayerCards = () => /*#__PURE__*/<div data-testid="player-cards-showcase" className="grid gap-6 sm:grid-cols-3">{CARDS.map((c, i) => /*#__PURE__*/<article data-testid={`showcase-player-card-${i}`} className="group relative overflow-hidden border border-white/10 bg-[#0D111A] transition-transform duration-500 hover:-translate-y-2 clip-slant" style={{
    transitionDelay: `${i * 40}ms`
  }}>{/*#__PURE__*/<div className="relative aspect-[3/4] overflow-hidden">{/*#__PURE__*/<img src={c.img} alt={`${c.role} player card example`} className="h-full w-full object-cover grayscale transition-[filter,transform] duration-700 group-hover:scale-105 group-hover:grayscale-0" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-t from-[#0D111A] via-[#0D111A]/10 to-transparent" />}{/*#__PURE__*/<span className="absolute left-0 top-5 px-3 py-1 font-mono-data text-[11px] font-bold uppercase tracking-widest text-[#07090E]" style={{
        background: c.color
      }}>{c.cat}</span>}</div>}{/*#__PURE__*/<div className="absolute bottom-0 left-0 right-0 p-5">{/*#__PURE__*/<p className="font-display text-5xl font-black italic leading-none" style={{
        color: c.color
      }}>{c.n}</p>}{/*#__PURE__*/<p className="mt-1 font-display text-xl font-bold uppercase">{c.role}</p>}{/*#__PURE__*/<p className="font-mono-data text-xs text-slate-300">Base price {/*#__PURE__*/<span data-ve-dynamic="true" style={{
          display: "contents"
        }}>{c.base}</span>}</p>}</div>}</article>)}</div>;
export { PlayerCards };
