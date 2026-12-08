import { Eyebrow, MaskLines } from "./Reveal";
import { motion } from "framer-motion";
const PageHero = ({
  eyebrow,
  lines,
  intro,
  image,
  testId
}) => /*#__PURE__*/<section data-testid={testId} className="relative overflow-hidden border-b border-white/10 pb-20 pt-36 lg:pb-28 lg:pt-44">{image && /*#__PURE__*/<div className="absolute inset-0">{/*#__PURE__*/<img src={image} alt="" className="h-full w-full object-cover opacity-25 grayscale" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-b from-[#07090E]/60 via-[#07090E]/80 to-[#07090E]" />}</div>}{/*#__PURE__*/<div className="grid-lines absolute inset-0 opacity-60" />}{/*#__PURE__*/<div className="relative mx-auto max-w-7xl px-5 lg:px-8">{/*#__PURE__*/<Eyebrow>{eyebrow}</Eyebrow>}{/*#__PURE__*/<MaskLines lines={lines} testId={`${testId}-title`} className="mt-6 font-display text-5xl font-black uppercase italic leading-[0.88] tracking-tight sm:text-7xl lg:text-8xl" />}{intro && /*#__PURE__*/<motion.p initial={{
      opacity: 0,
      y: 16
    }} animate={{
      opacity: 1,
      y: 0
    }} transition={{
      delay: 0.5,
      duration: 0.8
    }} className="mt-8 max-w-2xl text-base leading-relaxed text-slate-300 md:text-lg">{intro}</motion.p>}</div>}</section>;
export { PageHero };
