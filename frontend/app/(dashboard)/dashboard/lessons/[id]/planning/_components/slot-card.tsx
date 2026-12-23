"use client";

import { Ban } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { SlotAgeBand, slotAgeFrameClass } from "./slot-age-band";
import { slotFrameClass, type SlotAssignMode } from "./slot-assign-mode";
import { SlotCapacity } from "./slot-capacity";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

/**
 * Zoveel pillen passen er in een slot. Bij meer personen is de laatste pil "+N meer", dus dan staan er
 * MAX_PILLS - 1 namen (de volledige lijst staat in de dialog en de hover).
 */
export const MAX_PILLS = 4;

export interface SlotCardPerson {
  name: string;
  enrollmentId: string;
}

interface SlotCardContentProps {
  slot: SlotAgeLimits & {
    startTime: string;
    endTime: string;
    courtName: string | null;
    trainerName: string | null;
    maxCapacity: number;
  };
  status: SlotStatus;
  count: number;
  people: SlotCardPerson[];
  isAutoMerged: boolean;
  /** Null buiten toewijs-modus. */
  assignMode: SlotAssignMode | null;
  /** Smalle tegel: de band toont enkel de statusstip, zonder woord. */
  isNarrow?: boolean;
  onPersonClick: (enrollmentId: string) => void;
}

/**
 * Inhoud van een slot: leeftijdsband bovenaan (voor wie het is, met de status als stip en woord), daaronder
 * tijd en bezetting (3/4), de baan en trainer, en de ingeplande personen. Gedeeld door de mobiele kaart en de
 * weekkalender. De omlijsting (rand, klik, positie) zit op de aanroeper.
 */
export function SlotCardContent({
  slot,
  status,
  count,
  people,
  isAutoMerged,
  assignMode,
  isNarrow = false,
  onPersonClick,
}: SlotCardContentProps) {
  const t = useTranslations("planning");

  const hasOverflow = people.length > MAX_PILLS;
  const visiblePeople = hasOverflow ? people.slice(0, MAX_PILLS - 1) : people;

  const courtAndTrainer = assignMode?.declined ? (
    <span className="inline-flex items-center gap-1 text-amber-700">
      <Ban size={11} /> {t("declinedBadge")}
    </span>
  ) : (
    <>
      {[slot.courtName, slot.trainerName].filter(Boolean).join(" · ") || t("noCourtTrainer")}
      {isAutoMerged && <span className="ml-1 italic text-gray-400">auto</span>}
    </>
  );

  return (
    <div className="flex h-full flex-col">
      <SlotAgeBand slot={slot} status={status} showStatusLabel={!isNarrow} />

      <div className={`flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-3 pt-2.5 ${isNarrow ? "px-2" : "px-3"}`}>
        <div className="flex shrink-0 items-center justify-between gap-2">
          <span className={`whitespace-nowrap font-semibold tabular-nums text-gray-900 ${isNarrow ? "text-[13px]" : "text-sm"}`}>
            {slot.startTime}{isNarrow ? "–" : " – "}{slot.endTime}
          </span>
          <SlotCapacity count={count} max={slot.maxCapacity} className={SLOT_STATUS_STYLE[status].text} />
        </div>

        <p className="shrink-0 truncate text-xs text-gray-500">{courtAndTrainer}</p>

        {people.length > 0 ? (
          <div className="flex shrink-0 flex-wrap gap-1.5">
            {visiblePeople.map((person) => {
              const color = getAvatarColor(person.name);
              return (
                <button
                  key={person.enrollmentId}
                  data-testid="slot-person"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPersonClick(person.enrollmentId);
                  }}
                  className="flex items-center gap-1 rounded-full bg-white/80 py-0.5 pl-0.5 pr-2 hover:bg-white"
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full ${color.bg} ${color.text} text-[8px] font-bold`}
                  >
                    {getInitials(person.name)}
                  </span>
                  <span className="text-[11px] text-gray-700">{person.name}</span>
                </button>
              );
            })}
            {hasOverflow && (
              <span
                data-testid="slot-more-people"
                className="flex items-center rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-gray-600"
              >
                {t("morePeople", { count: people.length - visiblePeople.length })}
              </span>
            )}
          </div>
        ) : (
          <p className="shrink-0 text-[11px] text-gray-400">{t("noOneAssigned")}</p>
        )}
      </div>
    </div>
  );
}

/** Slot als kaart in de mobiele planning: omlijsting rond de gedeelde inhoud. */
export function SlotCard({
  onClick,
  ...content
}: Omit<SlotCardContentProps, "isNarrow"> & { onClick: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      className={`overflow-hidden rounded-xl border transition-shadow ${slotFrameClass(content.assignMode, slotAgeFrameClass(content.slot))}`}
    >
      <SlotCardContent {...content} />
    </div>
  );
}
