"use client";

import { Ban, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { SlotAgeBand } from "./slot-age-band";
import { slotFrameClass, type SlotAssignMode } from "./slot-assign-mode";
import { SlotCapacityPips } from "./slot-capacity-pips";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

export interface SlotCardPerson {
  name: string;
  enrollmentId: string;
}

interface SlotCardProps {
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
  isLocked: boolean;
  isAutoMerged: boolean;
  /** Null buiten toewijs-modus. */
  assignMode: SlotAssignMode | null;
  onClick: () => void;
  onPersonClick: (enrollmentId: string) => void;
}

/**
 * Slot als kaart (mobiele planning). De leeftijdsband bovenaan zegt voor wie het slot is, de status staat als
 * stip met woord rechts in die band, en de kaart zelf blijft wit: elke betekenis heeft één plek en één kleur.
 */
export function SlotCard({
  slot,
  status,
  count,
  people,
  isLocked,
  isAutoMerged,
  assignMode,
  onClick,
  onPersonClick,
}: SlotCardProps) {
  const t = useTranslations("planning");
  const statusStyle = SLOT_STATUS_STYLE[status];

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      className={`overflow-hidden rounded-xl border transition-shadow ${slotFrameClass(assignMode)}`}
    >
      <SlotAgeBand slot={slot} status={status} size="md" />

      <div className="flex flex-col gap-1.5 px-3 pb-3 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold tabular-nums text-gray-900">
            {slot.startTime} – {slot.endTime}
          </span>
          <span className="flex items-center gap-1.5">
            {isLocked && <Lock size={11} className="text-tennis-green" />}
            <SlotCapacityPips count={count} max={slot.maxCapacity} className={statusStyle.text} />
          </span>
        </div>

        <p className="truncate text-xs text-gray-500">
          {assignMode?.declined ? (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <Ban size={11} /> {t("declinedBadge")}
            </span>
          ) : (
            <>
              {[slot.courtName, slot.trainerName].filter(Boolean).join(" · ") || t("noCourtTrainer")}
              {isAutoMerged && <span className="ml-1 italic text-gray-400">auto</span>}
            </>
          )}
        </p>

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
