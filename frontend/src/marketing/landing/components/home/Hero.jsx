import { motion } from "framer-motion";
import { MaskLines } from "../site/Reveal";
import { SignUpButton } from "../site/SignUpButton";
import { Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMotionValue } from "framer-motion";
import { useSpring } from "framer-motion";
import { useTransform } from "framer-motion";
import { IMG, PHONE, PHONE_TEL } from "../../lib/api";
import { useScroll } from "framer-motion";
const TEAMS = [{
  name: "Thunder XI",
  color: "#00F0FF"
}, {
  name: "Royal Strikers",
  color: "#FFB800"
}, {
  name: "Coastal Kings",
  color: "#FF3366"
}];
const useTicker = () => {
  const [bid, setBid] = useState(1250000);
  const [team, setTeam] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      setBid(b => b >= 4800000 ? 1250000 : b + 250000);
      setTeam(x => (x + 1) % TEAMS.length);
    }, 1600);
    return () => clearInterval(t);
  }, []);
  return {
    bid,
    team: TEAMS[team]
  };
};
const TiltCard = () => {
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [14, -14]), {
    stiffness: 120,
    damping: 14
  });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-16, 16]), {
    stiffness: 120,
    damping: 14
  });
  const {
    bid,
    team
  } = useTicker();
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };
  return /*#__PURE__*/<div className="[perspective:1200px]" onMouseMove={onMove} onMouseLeave={() => {
    mx.set(0);
    my.set(0);
  }}>{/*#__PURE__*/<motion.div data-testid="hero-player-card" style={{
      rotateX: rx,
      rotateY: ry,
      transformStyle: "preserve-3d"
    }} initial={{
      opacity: 0,
      y: 60,
      rotateZ: 6
    }} animate={{
      opacity: 1,
      y: 0,
      rotateZ: 0
    }} transition={{
      duration: 1.2,
      delay: 0.5,
      ease: [0.16, 1, 0.3, 1]
    }} className="sweep relative mx-auto w-full max-w-[360px] overflow-hidden border border-white/15 bg-[#0D111A] shadow-[0_40px_120px_-20px_rgba(0,240,255,0.35)] clip-slant">{/*#__PURE__*/<div className="relative aspect-[4/5] overflow-hidden">{/*#__PURE__*/<img src={IMG.batter} alt="Cricket batter mid-shot shown on a PowerAuction player card" className="h-full w-full object-cover" style={{
          transform: "translateZ(30px) scale(1.08)"
        }} />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-t from-[#0D111A] via-transparent to-[#00F0FF]/20" />}{/*#__PURE__*/<span className="absolute left-4 top-4 bg-[var(--gold)] px-2 py-1 font-mono-data text-[11px] font-bold uppercase tracking-widest text-[#07090E]">Marquee · Demo</span>}{/*#__PURE__*/<span className="absolute right-4 top-4 flex items-center gap-1.5 bg-[var(--crimson)] px-2 py-1 font-mono-data text-[11px] font-bold uppercase text-white">{/*#__PURE__*/<span className="live-dot h-1.5 w-1.5 rounded-full bg-white" />} Live</span>}{/*#__PURE__*/<div className="absolute bottom-3 left-4 right-4" style={{
          transform: "translateZ(50px)"
        }}>{/*#__PURE__*/<p className="font-display text-4xl font-black uppercase italic leading-none">Player #07</p>}{/*#__PURE__*/<p className="font-mono-data text-xs text-slate-300">Batter · Right-hand · Base ₹5L</p>}</div>}</div>}{/*#__PURE__*/<div className="grid grid-cols-3 border-t border-white/10 text-center font-mono-data">{[["SR", "148"], ["AVG", "41.2"], ["RUNS", "1,204"]].map(([k, v]) => /*#__PURE__*/<div className="border-r border-white/10 py-3 last:border-r-0">{/*#__PURE__*/<p className="text-[11px] text-slate-400">{k}</p>}{/*#__PURE__*/<p className="text-lg font-bold">{v}</p>}</div>)}</div>}{/*#__PURE__*/<div className="flex items-center justify-between px-4 py-4" style={{
        background: `${team.color}1f`
      }}>{/*#__PURE__*/<div>{/*#__PURE__*/<p className="font-mono-data text-[11px] uppercase text-slate-300">Current bid</p>}{/*#__PURE__*/<p data-testid="hero-current-bid" className="font-mono-data text-2xl font-bold text-white">₹{/*#__PURE__*/<span data-ve-dynamic="true" style={{
              display: "contents"
            }}>{bid.toLocaleString("en-IN")}</span>}</p>}</div>}{/*#__PURE__*/<p className="text-right font-display text-lg font-extrabold uppercase pr-6" style={{
          color: team.color
        }}>{team.name}</p>}</div>}</motion.div>}</div>;
};
const Hero = () => {
  const ref = useRef(null);
  const {
    scrollYProgress
  } = useScroll({
    target: ref,
    offset: ["start start", "end start"]
  });
  const bgY = useTransform(scrollYProgress, [0, 1], ["0%", "25%"]);
  return /*#__PURE__*/<section ref={ref} data-testid="home-hero" className="relative min-h-[100svh] overflow-hidden pt-28 lg:pt-32">{/*#__PURE__*/<motion.div style={{
      y: bgY
    }} className="absolute inset-0 -z-0">{/*#__PURE__*/<img src={IMG.stadium} alt="" className="h-[120%] w-full object-cover opacity-35" />}{/*#__PURE__*/<div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,rgba(0,240,255,0.18),transparent_60%)]" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-b from-[#07090E]/70 via-[#07090E]/75 to-[#07090E]" />}</motion.div>}{/*#__PURE__*/<div className="grid-lines absolute inset-0 opacity-50" />}{/*#__PURE__*/<div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 lg:grid-cols-[1.25fr_1fr] lg:px-8">{/*#__PURE__*/<div>{/*#__PURE__*/<motion.p initial={{
          opacity: 0
        }} animate={{
          opacity: 1
        }} transition={{
          delay: 0.1
        }} className="inline-flex items-center gap-2 border border-[var(--crimson)]/50 bg-[var(--crimson)]/10 px-3 py-1 font-mono-data text-xs uppercase tracking-[0.2em] text-[#ff8fa8]">{/*#__PURE__*/<span className="live-dot h-2 w-2 rounded-full bg-[var(--crimson)]" />} Sports player auction software</motion.p>}{/*#__PURE__*/<MaskLines testId="hero-title" className="mt-6 font-display text-[3.9rem] font-black uppercase italic leading-[0.84] tracking-tight sm:text-8xl lg:text-[8rem]" lines={[{
          text: "Every bid."
        }, {
          text: "Live on the",
          className: "stroke-text"
        }, {
          text: "big screen.",
          className: "text-[var(--volt)]"
        }]} />}{/*#__PURE__*/<motion.p initial={{
          opacity: 0,
          y: 16
        }} animate={{
          opacity: 1,
          y: 0
        }} transition={{
          delay: 0.75,
          duration: 0.8
        }} className="mt-8 max-w-xl text-base leading-relaxed text-slate-300 md:text-lg">PowerAuction runs your cricket, football and league player auctions like a TV broadcast: player cards, real-time bidding, team purses and LED wall displays, all from one console.</motion.p>}{/*#__PURE__*/<motion.div initial={{
          opacity: 0,
          y: 16
        }} animate={{
          opacity: 1,
          y: 0
        }} transition={{
          delay: 0.9,
          duration: 0.8
        }} className="mt-10 flex flex-wrap items-center gap-4">{/*#__PURE__*/<SignUpButton testId="hero-signup-button" size="lg" label="Sign Up Free" />}{/*#__PURE__*/<a href={`tel:${PHONE_TEL}`} data-testid="hero-call-link" className="inline-flex h-14 items-center gap-2 border border-white/25 px-6 font-display text-lg font-bold uppercase tracking-wider transition-colors hover:border-[var(--gold)] hover:text-[var(--gold)]">{/*#__PURE__*/<Phone className="h-5 w-5" />} Call {/*#__PURE__*/<span data-ve-dynamic="true" style={{
              display: "contents"
            }}>{PHONE}</span>}</a>}</motion.div>}</div>}{/*#__PURE__*/<TiltCard />}</div>}</section>;
};
export { Hero };
