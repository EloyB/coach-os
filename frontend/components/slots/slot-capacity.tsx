/** Bezetting van een slot als "3/4", in de kleur van de status. */
export function SlotCapacity({ count, max, className }: { count: number; max: number; className: string }) {
  return <span className={`text-xs font-semibold tabular-nums ${className}`}>{count}/{max}</span>;
}
