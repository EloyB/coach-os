"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SlotAgeFields } from "@/components/forms/slot-age-fields";
import { LESSON_LEVELS } from "@/lib/api/lessonSeries";
import type { TrainerDto } from "@/lib/api/trainers";
import { formatAgeLimits, SLOT_AGE_PRESETS } from "@/lib/slot-age";
import { inputClass } from "@/lib/styles";
import type { WizardSlot } from "../_types";
import type { SlotDefaults } from "./calendar-week-view";
import { WizardSlotCardContent, wizardSlotFrameClass } from "./wizard-slot-card";

const PRESET_LABEL_KEY = {
  kids: "groupKids",
  teens: "groupTeens",
  adults: "groupAdults",
  open: "groupOpen",
} as const;

const selectTriggerClass =
  "w-full border border-gray-200 rounded-lg h-8 text-xs focus:ring-2 focus:ring-tennis-green/30 focus:border-tennis-green";

interface SlotDefaultsPanelProps {
  defaults: SlotDefaults;
  onChange: (defaults: SlotDefaults) => void;
  /** Trainers, met die van de club vooraan. */
  trainers: TrainerDto[];
  clubTrainerIds: ReadonlySet<string>;
  /** Leeftijdsgrens van de reeks uit stap 1: een slot kan niet ruimer zijn. */
  ageRange: { minAge: number; maxAge: number };
}

/**
 * Wat een nieuw slot meekrijgt: eerst voor welke leeftijdsgroep (sjabloon), met een live voorbeeld van het
 * resultaat, daaronder trainer, baan, max. aantal en eventueel eigen leeftijdsgrenzen en niveau.
 */
export function SlotDefaultsPanel({ defaults, onChange, trainers, clubTrainerIds, ageRange }: SlotDefaultsPanelProps) {
  const t = useTranslations("lessonWizard");
  const tAge = useTranslations("slotAge");

  function update(patch: Partial<SlotDefaults>) {
    onChange({ ...defaults, ...patch });
  }

  function handleTrainerChange(trainerId: string) {
    // "none" (de keuze "Geen") vindt geen trainer en wist de standaardtrainer.
    const trainer = trainers.find((tr) => tr.id === trainerId);
    update(
      trainer
        ? { trainerId, trainerName: `${trainer.firstName} ${trainer.lastName}` }
        : { trainerId: null, trainerName: null },
    );
  }

  const previewSlot: WizardSlot = {
    id: "preview",
    dayOfWeek: 0,
    startTime: "09:00",
    endTime: "10:00",
    trainerId: defaults.trainerId,
    trainerName: defaults.trainerName,
    courtName: defaults.courtName,
    maxStudents: defaults.maxStudents,
    level: defaults.level,
    minAge: defaults.minAge,
    maxAge: defaults.maxAge,
  };

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div>
        <h3 className="mb-0.5 text-sm font-semibold text-gray-900">{t("defaultsTitle")}</h3>
        <p className="text-[11px] leading-snug text-gray-400">{t("defaultsDesc")}</p>
      </div>

      {/* Leeftijdssjablonen: een klik wisselt de leeftijd van nieuwe sloten */}
      <div className="grid grid-cols-2 gap-1.5">
        {SLOT_AGE_PRESETS.map((preset) => {
          const selected = preset.minAge === defaults.minAge && preset.maxAge === defaults.maxAge;
          return (
            <button
              key={preset.group}
              type="button"
              data-testid={`age-preset-${preset.group}`}
              aria-pressed={selected}
              onClick={() => update({ minAge: preset.minAge ?? null, maxAge: preset.maxAge ?? null })}
              className={`flex min-w-0 flex-col rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                selected
                  ? "border-tennis-green bg-tennis-green/5 ring-1 ring-tennis-green"
                  : "border-gray-200 bg-white hover:bg-gray-50"
              }`}
            >
              <span className="text-xs font-semibold text-gray-800">{tAge(PRESET_LABEL_KEY[preset.group])}</span>
              <span className="truncate text-[11px] text-gray-400">
                {formatAgeLimits(preset) ?? tAge("allAges")}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live voorbeeld */}
      <div className="space-y-1.5">
        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-400">{t("defaultsPreview")}</p>
        <div data-testid="slot-defaults-preview" className={`overflow-hidden rounded-lg border ${wizardSlotFrameClass(previewSlot)}`}>
          <WizardSlotCardContent slot={previewSlot} />
        </div>
      </div>

      <div className="space-y-3 border-t border-gray-100 pt-3">
        {/* Trainer */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">{t("trainer")}</label>
          <Select onValueChange={handleTrainerChange} value={defaults.trainerId ?? "none"}>
            <SelectTrigger className={selectTriggerClass}>
              <SelectValue placeholder={t("trainerPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <span className="text-gray-400">{t("nonePicker")}</span>
              </SelectItem>
              {trainers.map((tr) => (
                <SelectItem key={tr.id} value={tr.id}>
                  <span className="inline-flex items-center gap-1.5">
                    {clubTrainerIds.has(tr.id) && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-tennis-green"
                        title={t("availableBadge")}
                        aria-label={t("availableBadge")}
                      />
                    )}
                    {tr.firstName} {tr.lastName}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Baan en max. aantal naast elkaar */}
        <div className="grid grid-cols-2 items-end gap-2.5">
          <div className="min-w-0">
            <label htmlFor="default-slot-court" className="mb-1 block text-xs font-medium text-gray-600">{t("courtName")}</label>
            <input
              id="default-slot-court"
              type="text"
              value={defaults.courtName ?? ""}
              onChange={(e) => update({ courtName: e.target.value || null })}
              placeholder={t("courtNamePlaceholder")}
              className={inputClass + " !h-8 !text-xs"}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="default-slot-max" className="mb-1 block text-xs font-medium text-gray-600">{t("maxStudents")}</label>
            <input
              id="default-slot-max"
              type="number"
              min={1}
              value={defaults.maxStudents}
              onChange={(e) => update({ maxStudents: parseInt(e.target.value) || 1 })}
              className={inputClass + " !h-8 !text-xs"}
            />
          </div>
        </div>

        {/* Eigen leeftijdsgrenzen (de sjablonen vullen deze velden in) */}
        <SlotAgeFields
          value={{ minAge: defaults.minAge, maxAge: defaults.maxAge }}
          onChange={({ minAge, maxAge }) => update({ minAge, maxAge })}
          series={ageRange}
          idPrefix="default-slot-age"
        />

        <details className="group">
          <summary className="cursor-pointer text-xs font-medium text-gray-500 hover:text-gray-700">
            {t("defaultsMore")}
          </summary>
          <div className="mt-2">
            <label className="mb-1 block text-xs font-medium text-gray-600">{t("level")}</label>
            <Select
              onValueChange={(value) => update({ level: value === "none" ? null : parseInt(value) })}
              value={defaults.level !== null ? String(defaults.level) : "none"}
            >
              <SelectTrigger className={selectTriggerClass}>
                <SelectValue placeholder={t("levelNone")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">
                  <span className="text-gray-400">{t("levelNone")}</span>
                </SelectItem>
                {Object.entries(LESSON_LEVELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </details>
      </div>

      <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-800">
        {t("defaultsOnlyNew")}
      </p>
    </div>
  );
}
