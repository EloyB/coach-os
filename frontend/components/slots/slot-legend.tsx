import { useTranslations } from "next-intl";
import { useAgeGroups, type SlotAgeLabel } from "@/lib/hooks/use-age-groups";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { AGE_COLOR_TONE } from "@/lib/slot-age-colors";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

const STATUS_ORDER: SlotStatus[] = ["concept", "offered", "confirmed", "empty"];

/**
 * Legende bij de slots: de kleur van een slot is de leeftijdsgroep, de stip rechtsboven in de band is de status.
 * Toont enkel de leeftijdsgroepen die in deze reeks voorkomen, en niets over leeftijd als geen enkel slot grenzen heeft.
 */
export function SlotLegend({ slots, showStatus = true }: { slots: SlotAgeLimits[]; showStatus?: boolean }) {
  const t = useTranslations("planning");
  const { groups: orgGroups, labelOf } = useAgeGroups();

  // Enkel de groepen die in deze reeks voorkomen, in de volgorde van de lijst: eerst de groepen,
  // dan "Andere leeftijd" en "Iedereen". Zonder één slot met grenzen is er niets over leeftijd te zeggen.
  const found = new Map<string, SlotAgeLabel>();
  for (const slot of slots) {
    const entry = labelOf(slot);
    if (!found.has(entry.key)) found.set(entry.key, entry);
  }
  const hasAgeLimits = [...found.keys()].some((k) => k !== "open");
  const order = [...orgGroups.map((g) => g.key), "other", "open"];
  const groups = hasAgeLimits ? [...found.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)) : [];

  return (
    <>
      {groups.map((group) => (
        <div key={group.key} className="flex shrink-0 items-center gap-1.5">
          <span className={`h-3 w-4 rounded ${AGE_COLOR_TONE[group.color]}`} />
          {group.label}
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
