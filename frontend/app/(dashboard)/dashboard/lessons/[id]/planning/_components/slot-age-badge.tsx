import { formatAgeLimits, slotAgeGroup, type SlotAgeGroup, type SlotAgeLimits } from "@/lib/slot-age";

/** Kleuren per leeftijdsgroep. Bewust niet amber of blauw: die horen bij de status van een slot. */
export const AGE_GROUP_STYLE: Record<SlotAgeGroup, { tone: string; dot: string }> = {
  kids: { tone: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500" },
  teens: { tone: "bg-pink-100 text-pink-800", dot: "bg-pink-500" },
  adults: { tone: "bg-indigo-100 text-indigo-800", dot: "bg-indigo-500" },
  open: { tone: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
};

/** Gekleurde chip met de leeftijdsgrenzen van een slot; niets zonder grenzen. */
export function SlotAgeBadge({ slot }: { slot: SlotAgeLimits }) {
  const label = formatAgeLimits(slot);
  if (!label) return null;
  const style = AGE_GROUP_STYLE[slotAgeGroup(slot)];

  return (
    <span
      data-testid="slot-age-badge"
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none ${style.tone}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {label}
    </span>
  );
}
