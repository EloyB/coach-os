"use client";

import type { ReactNode } from "react";
import { Ban } from "lucide-react";
import { useTranslations } from "next-intl";
import { getAvatarColor, getInitials } from "@/lib/planning-avatars";
import type { SlotAgeLimits } from "@/lib/slot-age";
import { SlotAgeBand } from "./slot-age-band";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";
import { slotFrameClass, type SlotAssignMode } from "./slot-assign-mode";
import { SlotCapacity } from "./slot-capacity";
import { pillCapacity, shortName, splitPeople } from "./slot-people";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";
import { SlotStatusIndicator } from "./slot-status-indicator";

/** Pixels per uur in een kalender met slots die personen tonen (planning), zodat de tegel niet afgekapt wordt. */
export const SLOT_ROW_HEIGHT_WITH_PEOPLE = 170;
/** Pixels per uur in een kalender met slots zonder personen (lesmomenten). */
export const SLOT_ROW_HEIGHT_COMPACT = 110;

export interface SlotCardPerson {
  name: string;
  enrollmentId: string;
}

export interface SlotCardContentProps {
  slot: SlotAgeLimits & {
    startTime: string;
    endTime: string;
    courtName: string | null;
    trainerName: string | null;
    maxCapacity: number;
  };
  /** Planning-status (concept, aangeboden, ...); zonder status toont de band er geen. */
  status?: SlotStatus;
  /** Aantal ingepland; zonder aantal staat er "max N". */
  count?: number;
  /** Ingeplande personen; zonder lijst toont het slot geen personen en ook geen "nog niemand". */
  people?: SlotCardPerson[];
  isAutoMerged?: boolean;
  /** De les is geannuleerd (lesmomenten): doorgestreepte tijd en een label in de band. */
  isCancelled?: boolean;
  /** Null of weggelaten buiten toewijs-modus. */
  assignMode?: SlotAssignMode | null;
  /** Smalle tegel: de band toont enkel de statusstip, zonder woord. */
  isNarrow?: boolean;
  /** Hoogte van de tegel in px (kalender). Zonder hoogte groeit de kaart mee. Bepaalt hoeveel namen er passen. */
  height?: number;
  /** Extra regel onder baan en trainer (bv. het niveau in de wizard). */
  extra?: ReactNode;
  onPersonClick?: (enrollmentId: string) => void;
}

/**
 * Inhoud van een slot: leeftijdsband bovenaan (voor wie het is, met rechts de status of "Geannuleerd"), daaronder
 * tijd en bezetting, de baan en trainer, en eventueel de ingeplande personen. Gedeeld door de planning (kaart en
 * kalendertegel) en de lesmomenten. De omlijsting (rand, klik, positie) zit op de aanroeper.
 */
export function SlotCardContent({
  slot,
  status,
  count,
  people,
  isAutoMerged = false,
  isCancelled = false,
  assignMode = null,
  isNarrow = false,
  height,
  extra,
  onPersonClick,
}: SlotCardContentProps) {
  const t = useTranslations("planning");

  // In een tegel met vaste hoogte tonen we korte namen, zodat ze passen; de volledige naam staat in de tooltip.
  const isFixedHeight = height !== undefined;
  // In een brede tegel passen er altijd twee pillen naast elkaar (elk hoogstens een halve rij, de naam kort af);
  // in een smalle tegel één per rij. Zo klopt pillCapacity en valt er nooit een pil buiten de tegel.
  const pillWidthClass = !isFixedHeight ? "max-w-full" : isNarrow ? "max-w-full" : "max-w-[calc(50%-3px)]";
  const { visible: visiblePeople, hidden: hiddenPeople } = splitPeople(
    people ?? [],
    pillCapacity(height, isNarrow),
  );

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
      <SlotAgeBand slot={slot}>
        {isCancelled ? (
          <span className="shrink-0 text-gray-500">{t("cancelledBadge")}</span>
        ) : (
          status && <SlotStatusIndicator status={status} showLabel={!isNarrow} />
        )}
      </SlotAgeBand>

      <div className={`flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-3 pt-2.5 ${isNarrow ? "px-2" : "px-3"}`}>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
          <span
            className={`whitespace-nowrap font-semibold tabular-nums text-gray-900 ${isNarrow ? "text-[13px]" : "text-sm"} ${isCancelled ? "line-through" : ""}`}
          >
            {slot.startTime}{isNarrow ? "–" : " – "}{slot.endTime}
          </span>
          {count === undefined ? (
            <span className="shrink-0 text-xs text-gray-400">{t("maxPlaces", { count: slot.maxCapacity })}</span>
          ) : (
            <SlotCapacity
              count={count}
              max={slot.maxCapacity}
              className={SLOT_STATUS_STYLE[status ?? "empty"].text}
            />
          )}
        </div>

        <p className="shrink-0 truncate text-xs text-gray-500">{courtAndTrainer}</p>

        {extra}

        {people !== undefined &&
          (people.length > 0 ? (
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
                      onPersonClick?.(person.enrollmentId);
                    }}
                    title={person.name}
                    className={`flex min-w-0 items-center gap-1 rounded-full bg-white/80 py-0.5 pl-0.5 pr-2 hover:bg-white ${pillWidthClass}`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${color.bg} ${color.text} text-[8px] font-bold`}
                    >
                      {getInitials(person.name)}
                    </span>
                    <span className="truncate text-[11px] text-gray-700">{isFixedHeight ? shortName(person.name) : person.name}</span>
                  </button>
                );
              })}
              {hiddenPeople > 0 && (
                <span
                  data-testid="slot-more-people"
                  className="flex items-center rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-gray-600"
                >
                  {t("morePeople", { count: hiddenPeople })}
                </span>
              )}
            </div>
          ) : (
            <p className="shrink-0 text-[11px] text-gray-400">{t("noOneAssigned")}</p>
          ))}
      </div>
    </div>
  );
}

/** Slot als kaart in de mobiele planning: omlijsting rond de gedeelde inhoud. */
export function SlotCard({
  onClick,
  ...content
}: Omit<SlotCardContentProps, "isNarrow"> & { onClick: () => void }) {
  const { frameClass } = useAgeGroups();
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      className={`overflow-hidden rounded-xl border transition-shadow ${slotFrameClass(content.assignMode ?? null, frameClass(content.slot))}`}
    >
      <SlotCardContent {...content} />
    </div>
  );
}
