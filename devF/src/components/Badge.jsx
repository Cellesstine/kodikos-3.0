const TONE_MAP = {
  amber: {
    wrapper: 'bg-amber-50/90 text-amber-800 border-amber-200/80',
    dot: 'bg-amber-500',
  },
  blue: {
    wrapper: 'bg-teal-50/90 text-teal-800 border-teal-200/80',
    dot: 'bg-teal-600',
  },
  success: {
    wrapper: 'bg-emerald-50/90 text-emerald-800 border-emerald-200/80',
    dot: 'bg-emerald-600',
  },
  danger: {
    wrapper: 'bg-rose-50/90 text-rose-700 border-rose-200/80',
    dot: 'bg-rose-600',
  },
  warning: {
    wrapper: 'bg-amber-50/90 text-amber-800 border-amber-200/80',
    dot: 'bg-amber-500',
  },
  neutral: {
    wrapper: 'bg-slate-100/90 text-slate-700 border-slate-200/90',
    dot: 'bg-slate-400',
  },
};

export default function Badge({
  children,
  tone = 'neutral',
  dot = false,
  className = '',
}) {
  const styles = TONE_MAP[tone] || TONE_MAP.neutral;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles.wrapper} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} />}
      {children}
    </span>
  );
}
