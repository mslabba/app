import { Logo } from "./Logo";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Phone } from "lucide-react";
import { SignUpButton } from "./SignUpButton";
import { X } from "lucide-react";
import { Menu } from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { PHONE, PHONE_TEL } from "../../lib/api";
const NAV = [{
  to: "/about",
  label: "About"
}, {
  to: "/services",
  label: "Services"
}, {
  // The design snapshot had no Pricing page; the app does, and the pricing
  // flow must stay reachable from the landing nav.
  to: "/pricing",
  label: "Pricing"
}, {
  to: "/blog",
  label: "Blog"
}, {
  to: "/faq",
  label: "FAQ"
}, {
  to: "/contact",
  label: "Contact"
}];
// The design snapshot's Testimonials page is deliberately not ported: every
// quote in it was a "[Placeholder testimonial]". No link to it anywhere.
const Nav = () => {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const {
    pathname
  } = useLocation();
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener("scroll", onScroll, {
      passive: true
    });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return /*#__PURE__*/<header className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-500 border-b ${scrolled || open ? "bg-[#07090E]/85 backdrop-blur-xl border-white/10" : "bg-transparent border-transparent"}`}>{/*#__PURE__*/<nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 lg:h-20 lg:px-8" aria-label="Main navigation">{/*#__PURE__*/<Logo />}{/*#__PURE__*/<ul className="hidden items-center gap-7 lg:flex">{NAV.map(n => /*#__PURE__*/<li>{/*#__PURE__*/<NavLink to={n.to} data-testid={`nav-${n.label.toLowerCase()}-link`} className={({
            isActive
          }) => `font-display text-base font-bold uppercase tracking-wider transition-colors duration-300 hover:text-[var(--volt)] ${isActive ? "text-[var(--volt)]" : "text-slate-200"}`}>{n.label}</NavLink>}</li>)}</ul>}{/*#__PURE__*/<div className="flex items-center gap-3">{/*#__PURE__*/<a href={`tel:${PHONE_TEL}`} data-testid="nav-phone-link" className="hidden items-center gap-2 font-mono-data text-xs text-slate-300 hover:text-[var(--gold)] xl:flex">{/*#__PURE__*/<Phone className="h-4 w-4" />} {PHONE}</a>}{/*#__PURE__*/<Link to="/login" data-testid="nav-login-link" className="hidden font-display text-base font-bold uppercase tracking-wider text-slate-200 transition-colors hover:text-[var(--volt)] lg:block">Log in</Link>}{/*#__PURE__*/<SignUpButton testId="nav-signup-button" size="sm" label="Sign Up" />}{/*#__PURE__*/<button data-testid="nav-mobile-menu-toggle" onClick={() => setOpen(o => !o)} className="grid h-10 w-10 place-items-center border border-white/15 lg:hidden" aria-label="Toggle menu" aria-expanded={open}>{open ? /*#__PURE__*/<X className="h-5 w-5" /> : /*#__PURE__*/<Menu className="h-5 w-5" />}</button>}</div>}</nav>}{/*#__PURE__*/<AnimatePresence>{open && /*#__PURE__*/<motion.div data-testid="mobile-menu" initial={{
        height: 0
      }} animate={{
        height: "auto"
      }} exit={{
        height: 0
      }} transition={{
        duration: 0.45,
        ease: [0.16, 1, 0.3, 1]
      }} className="overflow-hidden lg:hidden">{/*#__PURE__*/<ul className="space-y-1 px-5 pb-8 pt-2">{[{
            to: "/",
            label: "Home"
          }, ...NAV].map(n => /*#__PURE__*/<li>{/*#__PURE__*/<Link to={n.to} data-testid={`mobile-nav-${n.label.toLowerCase()}-link`} className="block border-b border-white/10 py-3 font-display text-3xl font-extrabold uppercase italic text-white hover:text-[var(--volt)]">{n.label}</Link>}</li>)}</ul>}{/*#__PURE__*/<div className="px-5 pb-8">{/*#__PURE__*/<SignUpButton testId="mobile-menu-signup-button" size="lg" label="Sign Up Your League" />}{/*#__PURE__*/<Link to="/login" data-testid="mobile-menu-login-link" className="mt-5 block text-center font-display text-xl font-bold uppercase tracking-wider text-slate-200 hover:text-[var(--volt)]">Log in</Link>}</div>}</motion.div>}</AnimatePresence>}</header>;
};
export { NAV };
export { Nav };
