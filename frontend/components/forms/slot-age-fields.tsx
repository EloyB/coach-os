"use client";

import { useTranslations } from "next-intl";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";
import { formatAgeLimits } from "@/lib/slot-age";
import { AGE_COLOR_DOT } from "@/lib/slot-age-colors";
import { inputClass } from "@/lib/styles";

export type SlotAgeValue = { minAge: number | null; maxAge: number | null };

/**
 * Geeft de sleutel van de foutmelding terug, of null als de grenzen kloppen. Spiegelt de backend:
 * niet negatief, minimum hoogstens maximum, en maximum niet boven dat van de reeks.
 */
export function slotAgeErrorKey(
  value: SlotAgeValue,
  series?: { minAge: number; maxAge: number },
): "minAboveMax" | "aboveSeries" | null {
  const { minAge, maxAge } = value;
  if (minAge !== null && maxAge !== null && minAge > maxAge) return "minAboveMax";
  if (series && maxAge !== null && maxAge > series.maxAge) return "aboveSeries";
  return null;
}

function parseAge(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) || n < 0 ? null : n;
}

/**
 * Twee optionele velden: vanaf welke en tot en met welke leeftijd dit weekslot is. Leeg = open voor iedereen.
 * Erboven staan de leeftijdsgroepen van de organisatie als snelkeuze: een klik vult de velden in. Het slot
 * bewaart enkel de cijfers, dus je kunt ze daarna nog aanpassen.
 */
export function SlotAgeFields({
  value,
  onChange,
  series,
  idPrefix = "slot-age",
  showPresets = true,
}: {
  value: SlotAgeValue;
  onChange: (value: SlotAgeValue) => void;
  /** De leeftijdsgrens van de reeks: een slot kan niet ruimer zijn. */
  series?: { minAge: number; maxAge: number };
  idPrefix?: string;
  /** Uit als de omliggende UI zelf al leeftijdssjablonen toont (de standaardwaarden in de wizard). */
  showPresets?: boolean;
}) {
  const t = useTranslations("slotAge");
  const { presets } = useAgeGroups();
  const errorKey = slotAgeErrorKey(value, series);

  return (
    <div>
      {showPresets && (
        <div className="mb-2.5">
          <p className="mb-1 text-xs font-medium text-gray-600">{t("presetsLabel")}</p>
          <div className="flex flex-wrap gap-1.5" data-testid={`${idPrefix}-presets`}>
            {presets.map((preset) => {
              const selected = preset.minAge === value.minAge && preset.maxAge === value.maxAge;
              return (
                <button
                  key={preset.key}
                  type="button"
                  data-testid={`${idPrefix}-preset-${preset.key}`}
                  aria-pressed={selected}
                  onClick={() => onChange({ minAge: preset.minAge, maxAge: preset.maxAge })}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    selected
                      ? "border-tennis-green bg-tennis-green/5 font-semibold text-gray-900 ring-1 ring-tennis-green"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${AGE_COLOR_DOT[preset.color]}`} aria-hidden />
                  <span>{preset.label}</span>
                  <span className="text-gray-400">{formatAgeLimits(preset) ?? t("allAges")}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 items-end gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-min`}
            className="block text-xs font-medium text-gray-600 mb-1"
          >
            {t("min")}
          </label>
          <input
            id={`${idPrefix}-min`}
            type="number"
            min={0}
            max={120}
            inputMode="numeric"
            value={value.minAge ?? ""}
            onChange={(e) => onChange({ ...value, minAge: parseAge(e.target.value) })}
            className={inputClass}
          />
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-max`}
            className="block text-xs font-medium text-gray-600 mb-1"
          >
            {t("max")}
          </label>
          <input
            id={`${idPrefix}-max`}
            type="number"
            min={0}
            max={120}
            inputMode="numeric"
            placeholder={series ? String(series.maxAge) : undefined}
            value={value.maxAge ?? ""}
            onChange={(e) => onChange({ ...value, maxAge: parseAge(e.target.value) })}
            className={inputClass}
          />
        </div>
      </div>
      {errorKey ? (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {t(errorKey, { min: series?.minAge ?? 0, max: series?.maxAge ?? 0 })}
        </p>
      ) : (
        <p className="mt-1 text-xs text-gray-400">{t("hint")}</p>
      )}
    </div>
  );
}
