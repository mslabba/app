import { motion } from "framer-motion";
const ease = [0.16, 1, 0.3, 1];
const Reveal = ({
  children,
  delay = 0,
  y = 28,
  className = ""
}) => /*#__PURE__*/<motion.div className={className} initial={{
  opacity: 0,
  y
}} whileInView={{
  opacity: 1,
  y: 0
}} viewport={{
  once: true,
  amount: 0.15
}} transition={{
  duration: 0.8,
  delay,
  ease
}}>{children}</motion.div>;
const MaskLines = ({
  lines,
  className = "",
  delay = 0.15,
  as: Tag = "h1",
  testId
}) => /*#__PURE__*/<Tag className={className} data-testid={testId}>{lines.map((line, i) => /*#__PURE__*/<span className="block overflow-hidden pb-[0.06em]">{/*#__PURE__*/<motion.span className={`block ${line.className || ""}`} initial={{
      y: "105%"
    }} animate={{
      y: "0%"
    }} transition={{
      duration: 1,
      delay: delay + i * 0.12,
      ease
    }}>{line.text}</motion.span>}</span>)}</Tag>;
const Eyebrow = ({
  children,
  color = "text-[var(--volt)]"
}) => /*#__PURE__*/<p className={`font-mono-data text-xs uppercase tracking-[0.28em] ${color} flex items-center gap-3`}>{/*#__PURE__*/<span className="h-px w-8 bg-current" />}{children}</p>;
export { Eyebrow };
export { MaskLines };
export { Reveal };
