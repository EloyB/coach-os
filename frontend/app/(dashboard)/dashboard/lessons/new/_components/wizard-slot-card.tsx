import { LESSON_LEVELS } from "@/lib/api/lessonSeries";
import { SlotCardContent } from "@/components/slots/slot-card";
import { slotAgeFrameClass } from "@/components/slots/slot-age-band";
import type { WizardSlot } from "../_types";

/** Tint van een slot in de wizard: dezelfde leeftijdskleur als in de planning en de lesmomenten. */
export function wizardSlotFrameClass(slot: WizardSlot): string {
  return slotAgeFrameClass(slot);
}

/** Een wizard-slot als slotkaart: leeftijdsband, tijd, max. aantal, baan · trainer en het niveau. Geen status of spelers. */
export function WizardSlotCardContent({ slot, isNarrow = false }: { slot: WizardSlot; isNarrow?: boolean }) {
  const level = slot.level !== null ? LESSON_LEVELS[slot.level] : null;

  return (
    <SlotCardContent
      slot={{
        startTime: slot.startTime,
        endTime: slot.endTime,
        courtName: slot.courtName,
        trainerName: slot.trainerName,
        maxCapacity: slot.maxStudents,
        minAge: slot.minAge,
        maxAge: slot.maxAge,
      }}
      isNarrow={isNarrow}
      extra={
        level && (
          <span className="shrink-0 self-start rounded bg-tennis-lime/30 px-1.5 py-0.5 text-[10px] leading-none text-tennis-green">
            {level}
          </span>
        )
      }
    />
  );
}
