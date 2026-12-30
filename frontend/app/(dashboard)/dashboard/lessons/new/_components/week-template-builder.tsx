"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { TrainerDto } from "@/lib/api/trainers";
import { formatDateShort } from "@/lib/date-utils";
import { localId } from "@/lib/local-id";
import type { WizardSlot } from "../_types";
import { SlotDialog } from "./slot-dialog";
import { WizardSlotCardContent } from "./wizard-slot-card";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";

const DAY_NAMES_SHORT = ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"];
const DAY_NAMES_FULL = [
  "Maandag",
  "Dinsdag",
  "Woensdag",
  "Donderdag",
  "Vrijdag",
  "Zaterdag",
  "Zondag",
];

function SlotCard({
  slot,
  variant,
  onRemove,
}: {
  slot: WizardSlot;
  variant: "grid" | "list";
  onRemove: () => void;
}) {
  const { frameClass } = useAgeGroups();
  return (
    <div className={`group relative overflow-hidden rounded-lg border ${frameClass(slot)}`}>
      <WizardSlotCardContent slot={slot} isNarrow={variant === "grid"} />
      <button
        type="button"
        onClick={onRemove}
        aria-label="Slot verwijderen"
        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded text-gray-500 opacity-0 transition-all hover:bg-white/70 hover:text-red-500 group-hover:opacity-100"
      >
        <X size={12} />
      </button>
    </div>
  );
}

interface WeekTemplateBuilderProps {
  slots: WizardSlot[];
  onChange: (slots: WizardSlot[]) => void;
  trainers: TrainerDto[];
  trainersLoading?: boolean;
  variant?: "grid" | "list";
  dayDates?: string[]; // 7 ISO dates (Mon–Sun) to show actual dates in list variant
  seriesStartDate?: string; // ISO date — days before this are disabled
  seriesEndDate?: string; // ISO date — days after this are disabled
  removeOnly?: boolean; // hide "Slot toevoegen" buttons, only allow removing
}

export function WeekTemplateBuilder({
  slots,
  onChange,
  trainers,
  trainersLoading,
  variant = "grid",
  dayDates,
  seriesStartDate,
  seriesEndDate,
  removeOnly,
}: WeekTemplateBuilderProps) {
  const t = useTranslations("lessonWizard");
  const [dialogDay, setDialogDay] = useState<number | null>(null);

  function handleAddSlot(slot: Omit<WizardSlot, "id">) {
    onChange([...slots, { ...slot, id: localId() }]);
  }

  function handleRemoveSlot(id: string) {
    onChange(slots.filter((s) => s.id !== id));
  }

  if (variant === "list") {
    return (
      <>
        <div className="divide-y divide-gray-100">
          {DAY_NAMES_FULL.map((day, dayIndex) => {
            const dayDate = dayDates?.[dayIndex];
            const isInRange =
              !dayDate ||
              !seriesStartDate ||
              !seriesEndDate ||
              (dayDate >= seriesStartDate && dayDate <= seriesEndDate);

            const daySlots = slots
              .filter((s) => s.dayOfWeek === dayIndex)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));

            return (
              <div
                key={dayIndex}
                className={`py-3 first:pt-0 last:pb-0 ${!isInRange ? "opacity-40" : ""}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-gray-700">
                    {day}
                    {dayDate && (
                      <span className="text-gray-400 font-normal ml-1.5">
                        {formatDateShort(dayDate)}
                      </span>
                    )}
                  </span>
                  {isInRange && !removeOnly && (
                    <button
                      type="button"
                      onClick={() => setDialogDay(dayIndex)}
                      disabled={trainersLoading}
                      className="flex items-center gap-1 text-xs text-gray-400 hover:text-tennis-green transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Plus size={12} />
                      {t("addSlot")}
                    </button>
                  )}
                </div>

                {isInRange && daySlots.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {daySlots.map((slot) => (
                      <SlotCard
                        key={slot.id}
                        slot={slot}
                        variant="list"
                        onRemove={() => handleRemoveSlot(slot.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-300 italic">—</p>
                )}
              </div>
            );
          })}
        </div>

        {dialogDay !== null && (
          <SlotDialog
            open
            dayOfWeek={dialogDay}
            trainers={trainers}
            onSave={handleAddSlot}
            onClose={() => setDialogDay(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <div className="grid grid-cols-7 gap-2 min-w-[640px]">
          {DAY_NAMES_SHORT.map((day, dayIndex) => {
            const daySlots = slots
              .filter((s) => s.dayOfWeek === dayIndex)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));

            return (
              <div key={dayIndex} className="flex flex-col gap-2">
                {/* Day header */}
                <div className="text-center py-2 bg-gray-50 rounded-lg">
                  <span className="text-xs font-semibold text-gray-600">
                    {day}
                  </span>
                </div>

                {/* Slot cards */}
                {daySlots.map((slot) => (
                  <SlotCard
                    key={slot.id}
                    slot={slot}
                    variant="grid"
                    onRemove={() => handleRemoveSlot(slot.id)}
                  />
                ))}

                {/* Add button */}
                {!removeOnly && (
                  <button
                    type="button"
                    onClick={() => setDialogDay(dayIndex)}
                    disabled={trainersLoading}
                    className="flex items-center justify-center gap-1 py-2.5 rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 hover:border-tennis-green/40 hover:text-tennis-green hover:bg-tennis-green/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus size={12} />
                    <span>{t("addSlot")}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {dialogDay !== null && (
        <SlotDialog
          open
          dayOfWeek={dialogDay}
          trainers={trainers}
          onSave={handleAddSlot}
          onClose={() => setDialogDay(null)}
        />
      )}
    </>
  );
}
