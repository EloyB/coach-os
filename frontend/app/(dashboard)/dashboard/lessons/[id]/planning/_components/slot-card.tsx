"use client";

import { Ban } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { SlotAgeBand } from "./slot-age-band";
import { slotFrameClass, type SlotAssignMode } from "./slot-assign-mode";
import { SlotCapacity } from "./slot-capacity";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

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

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold tabular-nums text-gray-900">
            {slot.startTime} – {slot.endTime}
          </span>
          <SlotCapacity count={count} max={slot.maxCapacity} className={SLOT_STATUS_STYLE[status].text} />
        </div>

        <p className="truncate text-xs text-gray-500">{courtAndTrainer}</p>

        {people.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {people.map((person) => {
              const color = getAvatarColor(person.name);
              return (
                <button
                  key={person.enrollmentId}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPersonClick(person.enrollmentId);
                  }}
                  className="flex items-center gap-1 rounded-full bg-gray-50 py-0.5 pl-0.5 pr-2 hover:bg-gray-100"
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
          </div>
        ) : (
          <p className="text-[11px] text-gray-400">{t("noOneAssigned")}</p>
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
      className={`overflow-hidden rounded-xl border transition-shadow ${slotFrameClass(content.assignMode)}`}
    >
      <SlotCardContent {...content} />
    </div>
  );
}
