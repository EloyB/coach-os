import { useTranslations } from "next-intl";
import { formatAgeLimits, slotAgeGroup, type SlotAgeGroup, type SlotAgeLimits } from "@/lib/slot-age";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

/** Kleuren per leeftijdsgroep. Bewust niet amber of blauw: die horen bij de status van een slot. */
export const AGE_GROUP_TONE: Record<SlotAgeGroup, string> = {
  kids: "bg-emerald-100 text-emerald-800",
  teens: "bg-pink-100 text-pink-800",
  adults: "bg-indigo-100 text-indigo-800",
  open: "bg-gray-100 text-gray-600",
};

/** Lichte tint van de hele slotkaart in dezelfde groepskleur als de band: rand en achtergrond. */
const AGE_GROUP_FRAME: Record<SlotAgeGroup, string> = {
  kids: "border-emerald-200 bg-emerald-50",
  teens: "border-pink-200 bg-pink-50",
  adults: "border-indigo-200 bg-indigo-50",
  open: "border-gray-200 bg-gray-50",
};

export function slotAgeFrameClass(slot: SlotAgeLimits): string {
  return AGE_GROUP_FRAME[slotAgeGroup(slot)];
}

/**
 * Band bovenaan een slot: links voor wie het slot is (de leeftijdsgrenzen), rechts de status als stip met woord.
 * Gedeeld door de slotkaart (mobiel) en de kalendertegel (desktop).
 */
export function SlotAgeBand({
  slot,
  status,
  showStatusLabel = true,
}: {
  slot: SlotAgeLimits;
  status: SlotStatus;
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
      className={`flex items-center justify-between gap-2 font-semibold leading-tight px-3 py-1.5 text-[11.5px] ${AGE_GROUP_TONE[slotAgeGroup(slot)]}`}
    >
      <span className="truncate">{formatAgeLimits(slot) ?? tAge("everyone")}</span>
      <span className="inline-flex shrink-0 items-center gap-1.5" title={statusLabel}>
        <span className={`h-2 w-2 rounded-full ${statusStyle.dot}`} />
        {showStatusLabel && statusLabel}
      </span>
    </div>
  );
}
