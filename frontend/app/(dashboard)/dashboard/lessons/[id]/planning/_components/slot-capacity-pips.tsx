const MAX_PIPS = 6;

/** Capaciteit als bolletjes (gevuld = bezet). Bij een groot slot een cijfer, want dan zijn bolletjes onleesbaar. */
export function SlotCapacityPips({ count, max, className }: { count: number; max: number; className: string }) {
  const label = `${count}/${max}`;

  if (max > MAX_PIPS) {
    return <span title={label} className={`text-xs font-semibold tabular-nums ${className}`}>{label}</span>;
  }

  return (
    <span title={label} role="img" aria-label={label} className={`inline-flex items-center gap-[3px] ${className}`}>
      {Array.from({ length: max }, (_, i) => (
        <span
          key={i}
          className={`h-2 w-2 rounded-full border-[1.5px] border-current ${i < count ? "bg-current" : "opacity-30"}`}
        />
      ))}
    </span>
  );
}
