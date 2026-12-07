const ITEMS = ["Cricket", "Football", "Kabaddi", "Volleyball", "Badminton", "Futsal", "Corporate leagues", "School tournaments", "Club championships"];
const Marquee = ({
  testId = "sports-marquee"
}) => /*#__PURE__*/<section data-testid={testId} aria-label="Sports supported" className="relative overflow-hidden border-y border-white/10 bg-[var(--gold)] py-5 text-[#07090E]">{/*#__PURE__*/<div className="marquee-track flex">{[...ITEMS, ...ITEMS, ...ITEMS, ...ITEMS].map((t, i) => /*#__PURE__*/<span className="flex items-center whitespace-nowrap font-display text-3xl font-black uppercase italic sm:text-5xl">{/*#__PURE__*/<span className="px-6">{t}</span>}{/*#__PURE__*/<span className="text-2xl">✦</span>}</span>)}</div>}</section>;
export { Marquee };
