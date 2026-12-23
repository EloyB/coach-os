"use client";

import { Ban, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { SlotAgeBand } from "./slot-age-band";
import type { SlotAssignMode } from "./slot-assign-mode";
import { SlotCapacityPips } from "./slot-capacity-pips";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

/** Onder deze hoogte (px) passen er geen avatars meer onder de baan-regel. */
const MIN_HEIGHT_FOR_PEOPLE = 64;

interface SlotTileContentProps {
  slot: SlotAgeLimits & { courtName: string | null; maxCapacity: number };
  status: SlotStatus;
  count: number;
  /** Namen van de ingeplande personen; de details zitten in de hover-popover. */
  peopleNames: string[];
  isLocked: boolean;
  isAutoMerged: boolean;
  assignMode: SlotAssignMode | null;
  /** Hoogte van de tegel in px. */
  height: number;
  /** De tegel deelt zijn kolom met andere sloten en is dus smal. */
  isNarrow: boolean;
}

/**
 * Inhoud van een slot in de weekkalender (desktop), zelfde opbouw als de slotkaart: leeftijdsband bovenaan,
 * daaronder de baan met de capaciteit als bolletjes, en de ingeplande personen. De tijd staat al op de kalenderas.
 * De omlijsting (positie, rand, klik) zit op de aanroeper.
 */
export function SlotTileContent({
  slot,
  status,
  count,
  peopleNames,
  isLocked,
  isAutoMerged,
  assignMode,
  height,
  isNarrow,
}: SlotTileContentProps) {
  const t = useTranslations("planning");

  return (
    <div className="flex h-full flex-col">
      <SlotAgeBand slot={slot} status={status} size="sm" showStatusLabel={!isNarrow} />

      <div className="flex min-h-0 flex-1 flex-col gap-1 px-2 py-1">
        <div className="flex items-center justify-between gap-1">
          <span className="truncate text-[10px] font-medium text-gray-500">
            {assignMode?.declined ? (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-700">
                <Ban size={9} />
                {t("declinedBadge")}
              </span>
            ) : (
              <>
                {slot.courtName}
                {isAutoMerged && <span className="ml-1 italic text-gray-400">auto</span>}
              </>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {isLocked && <Lock size={9} className="text-tennis-green" />}
            <SlotCapacityPips count={count} max={slot.maxCapacity} className={SLOT_STATUS_STYLE[status].text} />
          </span>
        </div>

        {height >= MIN_HEIGHT_FOR_PEOPLE && peopleNames.length > 0 && (
          <div className="flex flex-wrap items-center gap-0.5">
            {peopleNames.map((name, i) => {
              const color = getAvatarColor(name);
              return (
                <div
                  key={i}
                  title={name}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${color.bg} ${color.text} text-[8px] font-bold`}
                >
                  {getInitials(name)}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
