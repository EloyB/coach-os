"use client";

import { Ban, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import { formatAgeLimits, slotAgeGroup, type SlotAgeLimits } from "@/lib/slot-age";
import { AGE_GROUP_STYLE } from "./slot-age-badge";
import { SlotCapacityPips } from "./slot-capacity-pips";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

export interface SlotCardPerson {
  name: string;
  enrollmentId: string;
}

/** Hoe het slot eruitziet als er een persoon of groep wordt toegewezen. */
export interface SlotCardAssignMode {
  /** Past de eenheid nog (capaciteit en leeftijd)? */
  fits: boolean;
  preference?: string;
  /** Het slot werd eerder door deze eenheid geweigerd. */
  declined: boolean;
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
  assignMode: SlotCardAssignMode | null;
  onClick: () => void;
  onPersonClick: (enrollmentId: string) => void;
}

function frameClass(assignMode: SlotCardAssignMode | null): string {
  if (!assignMode) return "cursor-pointer border-gray-100 bg-white hover:shadow-sm";
  if (!assignMode.fits) return "cursor-not-allowed border-gray-200 bg-gray-50 opacity-60";
  const tone =
    assignMode.preference === "Preferred"
      ? "border-green-300 bg-green-50"
      : assignMode.preference === "Available"
        ? "border-blue-300 bg-blue-50"
        : "border-gray-200 bg-white";
  return `cursor-pointer ring-2 ring-tennis-green/30 ring-offset-1 ${tone}`;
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
  const tAge = useTranslations("slotAge");
  const ageTone = AGE_GROUP_STYLE[slotAgeGroup(slot)].tone;
  const statusStyle = SLOT_STATUS_STYLE[status];

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      className={`overflow-hidden rounded-xl border transition-shadow ${frameClass(assignMode)}`}
    >
      <div className={`flex items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] font-semibold ${ageTone}`}>
        <span>{formatAgeLimits(slot) ?? tAge("everyone")}</span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${statusStyle.dot}`} />
          {t(statusStyle.labelKey)}
        </span>
      </div>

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
