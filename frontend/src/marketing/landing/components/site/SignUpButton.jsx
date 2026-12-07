import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
const SignUpButton = ({
  testId,
  label = "Sign Up Free",
  size = "md",
  variant = "gold",
  to = "/signup"
}) => {
  const sizes = {
    sm: "h-10 px-4 text-sm",
    md: "h-12 px-6 text-base",
    lg: "h-14 px-8 text-lg"
  };
  const variants = {
    gold: "bg-[var(--gold)] text-[#07090E] hover:bg-white",
    volt: "bg-[var(--volt)] text-[#07090E] hover:bg-white",
    ghost: "border border-white/25 text-white hover:border-[var(--volt)] hover:text-[var(--volt)]"
  };
  return /*#__PURE__*/<Link to={to} data-testid={testId} className={`group relative inline-flex items-center justify-center gap-2 overflow-hidden font-display font-extrabold uppercase tracking-wider transition-[background-color,color,border-color,transform] duration-300 active:scale-[0.97] clip-tag pr-8 ${sizes[size]} ${variants[variant]}`}>{label}{/*#__PURE__*/<ArrowUpRight className="h-5 w-5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />}</Link>;
};
export { SignUpButton };
