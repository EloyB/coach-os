import { useTranslations } from "next-intl";
import { slotAgeGroup, type SlotAgeGroup, type SlotAgeLimits } from "@/lib/slot-age";
import { AGE_GROUP_TONE } from "./slot-age-band";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

const AGE_GROUP_ORDER: SlotAgeGroup[] = ["kids", "teens", "adults", "open"];
const AGE_GROUP_LABEL_KEY = {
  kids: "groupKids",
  teens: "groupTeens",
  adults: "groupAdults",
  open: "groupOpen",
} as const;
const STATUS_ORDER: SlotStatus[] = ["concept", "offered", "confirmed", "empty"];

/**
 * Legende bij de slots: de kleur van een slot is de leeftijdsgroep, de stip rechtsboven in de band is de status.
 * Toont enkel de leeftijdsgroepen die in deze reeks voorkomen, en niets over leeftijd als geen enkel slot grenzen heeft.
 */
export function SlotLegend({ slots, showStatus = true }: { slots: SlotAgeLimits[]; showStatus?: boolean }) {
  const t = useTranslations("planning");
  const tAge = useTranslations("slotAge");

  const present = new Set(slots.map(slotAgeGroup));
  const hasAgeLimits = present.size > 1 || !present.has("open");
  const groups = hasAgeLimits ? AGE_GROUP_ORDER.filter((g) => present.has(g)) : [];

  return (
    <>
      {groups.map((group) => (
        <div key={group} className="flex shrink-0 items-center gap-1.5">
          <span className={`h-3 w-4 rounded ${AGE_GROUP_TONE[group]}`} />
          {tAge(AGE_GROUP_LABEL_KEY[group])}
        </div>
      ))}
      {showStatus && groups.length > 0 && <span className="hidden h-3 w-px bg-gray-200 sm:block" />}
      {showStatus &&
        STATUS_ORDER.map((status) => (
          <div key={status} className="flex shrink-0 items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${SLOT_STATUS_STYLE[status].dot}`} />
            {t(SLOT_STATUS_STYLE[status].labelKey)}
          </div>
        ))}
    </>
  );
}
