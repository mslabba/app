import { Link } from 'react-router-dom';

// The real PowerAuction mark — the red 3D ribbon triangle
// (public/images/powerauction-logo.png). The design snapshot shipped a
// placeholder "P" glyph; that is never used here.
const LogoMark = ({ className = 'h-9 w-9' }) => (
  <img
    src="/images/powerauction-logo.png"
    alt=""
    className={className}
    aria-hidden="true"
  />
);

const Logo = ({ testId = 'nav-logo-link' }) => (
  <Link
    to="/"
    data-testid={testId}
    className="group flex items-center gap-2.5"
    aria-label="PowerAuction home"
  >
    <LogoMark className="h-9 w-9 transition-transform duration-500 group-hover:rotate-[-8deg]" />
    <span className="font-display text-2xl font-extrabold uppercase italic leading-none tracking-tight">
      Power<span className="text-[var(--volt)]">Auction</span>
    </span>
  </Link>
);

export { Logo, LogoMark };
