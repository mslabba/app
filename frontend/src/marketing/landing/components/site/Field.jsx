// Form field in the landing design: mono-data uppercase label, dark panel
// input with a volt focus ring. `icon` (a lucide component) renders inside
// the input on the left; `labelAction` renders a node at the right end of
// the label row (e.g. a "Forgot password?" link). Without either, the
// output is the same as before.
const Field = ({
  label,
  id,
  as = "input",
  children,
  className = "",
  icon: Icon,
  labelAction,
  ...props
}) => {
  const base = "mt-2 w-full border border-white/15 bg-[#0D111A] px-4 py-3 text-base text-white placeholder:text-slate-500 outline-none transition-[border-color,box-shadow] duration-300 focus:border-[var(--volt)] focus:shadow-[0_0_0_3px_rgba(0,240,255,0.15)]";
  const Tag = as;
  const control =
    as === "select" ? (
      <select id={id} className={Icon ? `${base.replace("mt-2 ", "")} pl-11` : base} {...props}>
        {children}
      </select>
    ) : (
      <Tag id={id} className={Icon ? `${base.replace("mt-2 ", "")} pl-11` : base} {...props} />
    );
  return (
    <label htmlFor={id} className={`block ${className}`}>
      <span className="flex items-center justify-between gap-3">
        <span className="font-mono-data text-xs uppercase tracking-[0.2em] text-slate-300">{label}</span>
        {labelAction}
      </span>
      {Icon ? (
        <span className="relative mt-2 block">
          <Icon
            className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          {control}
        </span>
      ) : (
        control
      )}
    </label>
  );
};
const SubmitButton = ({
  loading,
  label,
  testId
}) => /*#__PURE__*/<button type="submit" disabled={loading} data-testid={testId} className="inline-flex h-14 w-full items-center justify-center bg-[var(--gold)] px-8 font-display text-lg font-extrabold uppercase tracking-wider text-[#07090E] transition-[background-color,transform] duration-300 hover:bg-white active:scale-[0.98] disabled:opacity-60 sm:w-auto clip-tag sm:pr-12">{loading ? "Sending…" : label}</button>;
export { Field };
export { SubmitButton };
