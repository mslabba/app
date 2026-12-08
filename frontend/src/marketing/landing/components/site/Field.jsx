const Field = ({
  label,
  id,
  as = "input",
  children,
  className = "",
  ...props
}) => {
  const base = "mt-2 w-full border border-white/15 bg-[#0D111A] px-4 py-3 text-base text-white placeholder:text-slate-500 outline-none transition-[border-color,box-shadow] duration-300 focus:border-[var(--volt)] focus:shadow-[0_0_0_3px_rgba(0,240,255,0.15)]";
  const Tag = as;
  return /*#__PURE__*/<label htmlFor={id} className={`block ${className}`}>{/*#__PURE__*/<span className="font-mono-data text-xs uppercase tracking-[0.2em] text-slate-300">{label}</span>}{as === "select" ? /*#__PURE__*/<select id={id} className={base} {...props}>{children}</select> : /*#__PURE__*/<Tag id={id} className={base} {...props} />}</label>;
};
const SubmitButton = ({
  loading,
  label,
  testId
}) => /*#__PURE__*/<button type="submit" disabled={loading} data-testid={testId} className="inline-flex h-14 w-full items-center justify-center bg-[var(--gold)] px-8 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] transition-[background-color,transform] duration-300 hover:bg-white active:scale-[0.98] disabled:opacity-60 sm:w-auto clip-tag sm:pr-12">{loading ? "Sending…" : label}</button>;
export { Field };
export { SubmitButton };
