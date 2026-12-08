import { IMG } from '../../lib/api';
import { Eyebrow, MaskLines, Reveal } from './Reveal';
import { LogoMark } from './Logo';

// Shared shell for the auth pages (login / register / reset password):
// the landing design's dark broadcast look — arena photo at low opacity,
// gold eyebrow, Barlow Condensed display title, narrow centred card.
// The pages live inside LandingShell, so the landing Nav + Footer wrap them.
export function AuthLayout({ eyebrow, title, intro, children, wide = false, testId, cardTestId }) {
  return (
    <section data-testid={testId} className="relative min-h-screen overflow-hidden pb-24 pt-32 lg:pt-40">
      <img src={IMG.arena} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-15" />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#07090E]/70 to-[#07090E]" />
      <div className={`relative mx-auto px-5 lg:px-8 ${wide ? 'max-w-2xl' : 'max-w-xl'}`}>
        <Reveal className="flex flex-col items-center text-center">
          <LogoMark className="h-14 w-14" />
          <div className="mt-8 flex justify-center">
            <Eyebrow color="text-[var(--gold)]">{eyebrow}</Eyebrow>
          </div>
          <MaskLines
            className="mt-6 font-display text-6xl font-black uppercase italic leading-[0.86] sm:text-7xl"
            lines={title}
          />
          {intro && <p className="mt-5 max-w-md text-slate-300">{intro}</p>}
        </Reveal>
        <Reveal delay={0.1}>
          <div
            data-testid={cardTestId}
            className="mt-10 border border-white/10 bg-[#07090E]/80 p-6 backdrop-blur-xl sm:p-8"
          >
            {children}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

// Gold primary button, full width — same treatment as the landing
// SubmitButton, but always full width for auth cards.
export function AuthButton({ loading, loadingLabel, children, testId, disabled, type = 'submit', onClick }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      data-testid={testId}
      className="clip-tag inline-flex h-14 w-full items-center justify-center gap-2 bg-[var(--gold)] px-8 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] transition-[background-color,transform] duration-300 hover:bg-white active:scale-[0.98] disabled:opacity-60"
    >
      {loading ? loadingLabel : children}
    </button>
  );
}

// Secondary button for auth cards (Google sign-in, Cancel).
export function AuthSecondaryButton({ children, testId, disabled, type = 'button', onClick }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="inline-flex h-14 w-full items-center justify-center gap-2 border border-white/15 bg-transparent px-8 font-display text-lg font-bold uppercase tracking-wider text-white transition-colors duration-300 hover:border-[var(--volt)] hover:text-[var(--volt)] disabled:opacity-60"
    >
      {children}
    </button>
  );
}

// "Or continue with" style divider for auth cards.
export function AuthDivider({ children }) {
  return (
    <div className="my-6 flex items-center gap-4" aria-hidden="true">
      <span className="h-px flex-1 bg-white/10" />
      <span className="font-mono-data text-xs uppercase tracking-[0.2em] text-slate-400">{children}</span>
      <span className="h-px flex-1 bg-white/10" />
    </div>
  );
}

// Loading state while the auth context resolves (login / register).
export function AuthLoading() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="flex flex-col items-center gap-4">
        <div
          className="h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-[var(--volt)]"
          aria-hidden="true"
        />
        <p className="font-mono-data text-xs uppercase tracking-[0.2em] text-slate-300">Checking authentication…</p>
      </div>
    </div>
  );
}
