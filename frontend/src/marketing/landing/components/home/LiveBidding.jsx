import { motion } from "framer-motion";
import { Gavel } from "lucide-react";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { IMG } from "../../lib/api";
const START = [{
  name: "Thunder XI",
  color: "#00F0FF",
  purse: 10000000
}, {
  name: "Royal Strikers",
  color: "#FFB800",
  purse: 10000000
}, {
  name: "Coastal Kings",
  color: "#FF3366",
  purse: 10000000
}];
const BASE = 500000;
const STEP = 250000;
const fmt = n => `₹${n.toLocaleString("en-IN")}`;
const LiveBidding = () => {
  const [teams, setTeams] = useState(START);
  const [bid, setBid] = useState(BASE);
  const [leader, setLeader] = useState(null);
  const [sold, setSold] = useState(false);
  const [log, setLog] = useState([]);
  const raise = i => {
    if (sold) return;
    const next = leader === null ? BASE : bid + STEP;
    if (next > teams[i].purse) return;
    setBid(next);
    setLeader(i);
    setLog(l => [`${teams[i].name} bids ${fmt(next)}`, ...l].slice(0, 4));
  };
  const hammer = () => {
    if (leader === null || sold) return;
    setTeams(t => t.map((x, i) => i === leader ? {
      ...x,
      purse: x.purse - bid
    } : x));
    setSold(true);
    setLog(l => [`SOLD to ${teams[leader].name} for ${fmt(bid)}`, ...l].slice(0, 4));
  };
  const reset = () => {
    setBid(BASE);
    setLeader(null);
    setSold(false);
  };
  return /*#__PURE__*/<div data-testid="live-bidding-simulator" className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">{/*#__PURE__*/<div className="relative overflow-hidden border border-white/10 bg-[#0D111A] clip-slant">{/*#__PURE__*/<img src={IMG.allrounder} alt="All-rounder player up for auction in the bidding demo" className="aspect-[4/3] w-full object-cover opacity-80" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-t from-[#0D111A] to-transparent" />}{/*#__PURE__*/<div className="absolute bottom-5 left-5 right-5">{/*#__PURE__*/<p className="font-mono-data text-xs uppercase tracking-widest text-[var(--gold)]">Lot 23 · All-rounder</p>}{/*#__PURE__*/<p className="font-display text-4xl font-black uppercase italic">Player #23</p>}{/*#__PURE__*/<motion.p initial={{
          scale: 1.25,
          color: "#FFB800"
        }} animate={{
          scale: 1,
          color: "#ffffff"
        }} data-testid="sim-current-bid" className="origin-left font-mono-data text-4xl font-bold">{fmt(bid)}</motion.p>}{/*#__PURE__*/<p data-testid="sim-leader" className="mt-1 font-display text-xl font-bold uppercase" style={{
          color: leader !== null ? teams[leader].color : "#94A3B8"
        }}>{sold ? `Sold · ${teams[leader].name}` : leader !== null ? `Leading · ${teams[leader].name}` : "Awaiting opening bid"}</p>}</div>}{sold && /*#__PURE__*/<motion.div initial={{
        scale: 2,
        opacity: 0,
        rotate: -18
      }} animate={{
        scale: 1,
        opacity: 1,
        rotate: -12
      }} className="absolute right-5 top-5 border-4 border-[var(--crimson)] px-4 py-1 font-display text-4xl font-black uppercase text-[var(--crimson)]">Sold</motion.div>}</div>}{/*#__PURE__*/<div className="flex flex-col gap-3">{/*#__PURE__*/<p className="font-mono-data text-xs uppercase tracking-widest text-slate-400">Try it · tap a team to raise by {/*#__PURE__*/<span data-ve-dynamic="true" style={{
          display: "contents"
        }}>{fmt(STEP)}</span>}</p>}{teams.map((t, i) => /*#__PURE__*/<button data-testid={`sim-bid-team-${i}`} onClick={() => raise(i)} disabled={sold} className="group flex items-center justify-between border border-white/10 bg-[#121826] px-5 py-4 text-left transition-[border-color,background-color,transform] duration-300 hover:-translate-y-0.5 disabled:opacity-60" style={{
        borderColor: leader === i ? t.color : undefined
      }}>{/*#__PURE__*/<span className="font-display text-2xl font-extrabold uppercase" style={{
          color: t.color
        }}>{t.name}</span>}{/*#__PURE__*/<span className="text-right font-mono-data text-xs text-slate-300">Purse{/*#__PURE__*/<br />}{/*#__PURE__*/<span className="text-sm text-white">{fmt(t.purse)}</span>}</span>}</button>)}{/*#__PURE__*/<div className="mt-1 flex gap-3">{/*#__PURE__*/<button data-testid="sim-hammer-button" onClick={hammer} className="flex h-12 flex-1 items-center justify-center gap-2 bg-[var(--crimson)] font-display text-lg font-extrabold uppercase tracking-wider text-white transition-transform active:scale-95">{/*#__PURE__*/<Gavel className="h-5 w-5" />} Hammer</button>}{/*#__PURE__*/<button data-testid="sim-reset-button" onClick={reset} aria-label="Next player" className="grid h-12 w-12 place-items-center border border-white/20 hover:border-[var(--volt)]">{/*#__PURE__*/<RotateCcw className="h-5 w-5" />}</button>}</div>}{/*#__PURE__*/<ul data-testid="sim-bid-log" className="mt-2 space-y-1 font-mono-data text-xs text-slate-300">{log.map((l, i) => /*#__PURE__*/<li className={i === 0 ? "text-[var(--volt)]" : ""}>› {/*#__PURE__*/<span data-ve-dynamic="true" style={{
            display: "contents"
          }}>{l}</span>}</li>)}</ul>}</div>}</div>;
};
export { LiveBidding };
