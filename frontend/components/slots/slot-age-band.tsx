import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { formatAgeLimits, type SlotAgeLimits } from "@/lib/slot-age";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";

/**
 * Band bovenaan een slot: links voor wie het slot is (de leeftijdsgrenzen), rechts wat de aanroeper meegeeft
 * (de status in de planning, "Geannuleerd" bij een les). Gedeeld door de planning en de lesmomenten.
 */
export function SlotAgeBand({ slot, children }: { slot: SlotAgeLimits; children?: ReactNode }) {
  const tAge = useTranslations("slotAge");
  const { toneClass } = useAgeGroups();

  return (
    <div
      data-testid="slot-age-band"
      className={`flex items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] font-semibold leading-tight ${toneClass(slot)}`}
    >
      <span className="truncate">{formatAgeLimits(slot) ?? tAge("everyone")}</span>
      {children}
    </div>
  );
}
