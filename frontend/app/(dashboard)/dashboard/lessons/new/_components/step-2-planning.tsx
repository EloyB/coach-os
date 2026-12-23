"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, AlertTriangle } from "lucide-react";
import { getTrainers, isAssignableTrainer } from "@/lib/api/trainers";
import { getTrainerAvailabilities } from "@/lib/api/trainerAvailabilities";
import type { WizardSlot } from "../_types";
import { findSlotConflicts } from "../_lib/slot-conflicts";
import { CalendarWeekView, type SlotDefaults } from "./calendar-week-view";
import { SlotDefaultsPanel } from "./slot-defaults-panel";
import { SlotSuggestionsPanel } from "./slot-suggestions-panel";

const DAY_NAMES_SHORT = ["ma", "di", "wo", "do", "vr", "za", "zo"];

interface Step2Props {
  slots: WizardSlot[];
  tennisClubId: string;
  /** Leeftijdsgrens van de reeks uit stap 1: een slot kan niet ruimer zijn. */
  ageRange: { minAge: number; maxAge: number };
  onNext: (slots: WizardSlot[]) => void;
  onBack: () => void;
}

export function Step2Planning({
  slots: initialSlots,
  tennisClubId,
  ageRange,
  onNext,
  onBack,
}: Step2Props) {
  const t = useTranslations("lessonWizard");
  const [slots, setSlots] = useState<WizardSlot[]>(initialSlots);

  const { data: trainers = [] } = useQuery({
    queryKey: ["trainers"],
    queryFn: getTrainers,
  });
  const assignableTrainers = trainers.filter(isAssignableTrainer);

  const { data: availabilities = [] } = useQuery({
    queryKey: ["trainerAvailabilities"],
    queryFn: getTrainerAvailabilities,
  });

  const clubTrainerIds = new Set(
    availabilities
      // null club = beschikbaar bij eender welke club -> matcht deze club ook.
      .filter((a) => a.tennisClubId === null || a.tennisClubId === tennisClubId)
      .map((a) => a.trainerId)
  );
  const sortedAssignableTrainers = [...assignableTrainers].sort(
    (a, b) => Number(clubTrainerIds.has(b.id)) - Number(clubTrainerIds.has(a.id))
  );

  const [defaults, setDefaults] = useState<SlotDefaults>({
    trainerId: null,
    trainerName: null,
    courtName: null,
    maxStudents: 4,
    level: null,
    minAge: null,
    maxAge: null,
  });

  // Naamloze parallelle lessen zijn toegestaan; alleen een dubbel gebruikte expliciete baan blokkeert.
  const conflicts = findSlotConflicts(slots);
  const hasConflicts = conflicts.length > 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h2 className="font-semibold text-gray-900 mb-1">{t("step2Title")}</h2>
        <p className="text-sm text-gray-400">{t("step2Desc")}</p>
      </div>

      {/* Calendar + defaults sidebar — stapelt op mobiel (defaults eerst, dan kalender) */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Calendar */}
        <div className="order-2 min-w-0 lg:order-1 lg:flex-1">
          <CalendarWeekView
            slots={slots}
            onChange={setSlots}
            defaults={defaults}
            tennisClubId={tennisClubId}
          />
        </div>

        {/* Zijbalk: suggesties en wat een nieuw slot meekrijgt */}
        <div className="order-1 w-full shrink-0 space-y-4 lg:order-2 lg:w-56 lg:sticky lg:top-8">
          <SlotSuggestionsPanel
            tennisClubId={tennisClubId}
            defaults={defaults}
            onApply={(newSlots) => setSlots((current) => [...current, ...newSlots])}
          />

          <SlotDefaultsPanel
            defaults={defaults}
            onChange={setDefaults}
            trainers={sortedAssignableTrainers}
            clubTrainerIds={clubTrainerIds}
            ageRange={ageRange}
          />
        </div>
      </div>

      {/* Conflict-waarschuwing: parallelle slots zonder onderscheidende baannaam */}
      {hasConflicts && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
            <AlertTriangle size={15} />
            {t("slotConflictTitle")}
          </div>
          <ul className="mt-1.5 space-y-1 pl-6 text-xs text-amber-700 list-disc">
            {conflicts.map((c) => (
              <li key={`${c.dayOfWeek}-${c.startTime}-${c.courtName}`}>
                {c.missingCourt
                  ? t("slotConflictMissingCourt", {
                      day: DAY_NAMES_SHORT[c.dayOfWeek],
                      time: c.startTime,
                    })
                  : t("slotConflictDuplicate", {
                      day: DAY_NAMES_SHORT[c.dayOfWeek],
                      time: c.startTime,
                      court: c.courtName,
                    })}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
        >
          <ChevronLeft size={15} />
          {t("previous")}
        </button>
        <button
          type="button"
          onClick={() => onNext(slots)}
          disabled={hasConflicts}
          className="flex items-center gap-2 px-5 py-2.5 bg-tennis-green text-white text-sm font-semibold rounded-lg hover:bg-tennis-green/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {t("next")}
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
