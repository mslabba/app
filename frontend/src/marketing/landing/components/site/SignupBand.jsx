import { Reveal } from "./Reveal";
import { SignUpButton } from "./SignUpButton";
const SignupBand = ({
  title = "Ready for auction night?",
  text = "Tell us about your league and we'll set up your teams, players and LED display with you."
}) => /*#__PURE__*/<section data-testid="signup-band" className="relative overflow-hidden bg-[var(--volt)] text-[#07090E]">{/*#__PURE__*/<div className="grid-lines absolute inset-0 opacity-40 mix-blend-multiply" />}{/*#__PURE__*/<div className="relative mx-auto flex max-w-7xl flex-col gap-8 px-5 py-20 md:flex-row md:items-end md:justify-between lg:px-8 lg:py-28">{/*#__PURE__*/<Reveal>{/*#__PURE__*/<h2 className="max-w-3xl font-display text-5xl font-black uppercase italic leading-[0.88] sm:text-7xl">{title}</h2>}{/*#__PURE__*/<p className="mt-5 max-w-xl text-base font-medium md:text-lg">{text}</p>}</Reveal>}{/*#__PURE__*/<Reveal delay={0.1}>{/*#__PURE__*/<SignUpButton testId="signup-band-button" size="lg" label="Sign Up Now" variant="gold" />}</Reveal>}</div>}</section>;
export { SignupBand };
