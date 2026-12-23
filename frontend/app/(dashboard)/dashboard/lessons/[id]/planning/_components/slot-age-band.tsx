import { useTranslations } from "next-intl";
import { formatAgeLimits, slotAgeGroup, type SlotAgeGroup, type SlotAgeLimits } from "@/lib/slot-age";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

/** Kleuren per leeftijdsgroep. Bewust niet amber of blauw: die horen bij de status van een slot. */
const AGE_GROUP_TONE: Record<SlotAgeGroup, string> = {
  kids: "bg-emerald-100 text-emerald-800",
  teens: "bg-pink-100 text-pink-800",
  adults: "bg-indigo-100 text-indigo-800",
  open: "bg-gray-100 text-gray-600",
};

const SIZE_CLASS = {
  md: "px-3 py-1.5 text-[11.5px]",
  sm: "px-2 py-0.5 text-[10px]",
} as const;

/**
 * Band bovenaan een slot: links voor wie het slot is (de leeftijdsgrenzen), rechts de status als stip met woord.
 * Gedeeld door de slotkaart (mobiel) en de kalendertegel (desktop).
 */
export function SlotAgeBand({
  slot,
  status,
  size,
  showStatusLabel = true,
}: {
  slot: SlotAgeLimits;
  status: SlotStatus;
  size: keyof typeof SIZE_CLASS;
  /** Verberg het woord in een smalle tegel; de stip blijft. */
  showStatusLabel?: boolean;
}) {
  const t = useTranslations("planning");
  const tAge = useTranslations("slotAge");
  const statusStyle = SLOT_STATUS_STYLE[status];
  const statusLabel = t(statusStyle.labelKey);

  return (
    <div
      data-testid="slot-age-band"
      className={`flex items-center justify-between gap-2 font-semibold leading-tight ${SIZE_CLASS[size]} ${AGE_GROUP_TONE[slotAgeGroup(slot)]}`}
    >
      <span className="truncate">{formatAgeLimits(slot) ?? tAge("everyone")}</span>
      <span className="inline-flex shrink-0 items-center gap-1.5" title={statusLabel}>
        <span className={`h-2 w-2 rounded-full ${statusStyle.dot}`} />
        {showStatusLabel && statusLabel}
      </span>
    </div>
  );
}
