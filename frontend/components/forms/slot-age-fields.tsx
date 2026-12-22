"use client";

import { useTranslations } from "next-intl";
import { inputClass } from "@/lib/styles";

export type SlotAgeValue = { minAge: number | null; maxAge: number | null };

/**
 * Geeft de sleutel van de foutmelding terug, of null als de grenzen kloppen. Spiegelt de backend:
 * niet negatief, minimum hoogstens maximum, en binnen de leeftijdsgrens van de reeks.
 */
export function slotAgeErrorKey(
  value: SlotAgeValue,
  series?: { minAge: number; maxAge: number },
): "minAboveMax" | "belowSeries" | "aboveSeries" | null {
  const { minAge, maxAge } = value;
  if (minAge !== null && maxAge !== null && minAge > maxAge) return "minAboveMax";
  if (series && minAge !== null && minAge < series.minAge) return "belowSeries";
  if (series && maxAge !== null && maxAge > series.maxAge) return "aboveSeries";
  return null;
}

function parseAge(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) || n < 0 ? null : n;
}

/** Twee optionele velden: vanaf welke en tot en met welke leeftijd dit weekslot is. Leeg = open voor iedereen. */
export function SlotAgeFields({
  value,
  onChange,
  series,
  idPrefix = "slot-age",
}: {
  value: SlotAgeValue;
  onChange: (value: SlotAgeValue) => void;
  /** De leeftijdsgrens van de reeks: een slot kan niet ruimer zijn. */
  series?: { minAge: number; maxAge: number };
  idPrefix?: string;
}) {
  const t = useTranslations("slotAge");
  const errorKey = slotAgeErrorKey(value, series);

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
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
            placeholder={series ? String(series.minAge) : undefined}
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
