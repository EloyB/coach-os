"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { getAgeGroups } from "@/lib/api/ageGroups";
import {
  DEFAULT_AGE_GROUPS,
  formatAgeLimits,
  matchingAgeGroup,
  slotColor,
  type AgeGroup,
  type SlotAgeLimits,
} from "@/lib/slot-age";
import { AGE_COLOR_FRAME, AGE_COLOR_TONE, type SlotColor } from "@/lib/slot-age-colors";

export interface AgeGroupOption {
  /** Stabiele sleutel: "kids", "teens", "adults" bij de standaardgroepen, anders de naam. */
  key: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
  color: SlotColor;
}

export interface SlotAgeLabel {
  key: string;
  label: string;
  color: SlotColor;
}

/**
 * De leeftijdsgroepen van de organisatie (Instellingen), of de standaardgroepen als er geen zijn ingesteld.
 * Geeft ook de kleur van een slot: de planning, de lesmomenten, de wizard en de legenda gebruiken dezelfde regel.
 */
export function useAgeGroups() {
  const tAge = useTranslations("slotAge");
  const { data, isLoading } = useQuery({
    queryKey: ["ageGroups"],
    queryFn: getAgeGroups,
    staleTime: 5 * 60 * 1000,
  });

  const custom: AgeGroup[] = data?.groups ?? [];
  const isCustom = custom.length > 0;

  const groups: AgeGroupOption[] = isCustom
    ? custom.map((g) => ({ key: g.name, label: g.name, minAge: g.minAge, maxAge: g.maxAge, color: g.color }))
    : DEFAULT_AGE_GROUPS.map((g) => ({
        key: g.key,
        label: tAge(g.nameKey),
        minAge: g.minAge,
        maxAge: g.maxAge,
        color: g.color,
      }));

  /** Sjablonen voor nieuwe sloten in de wizard: de groepen, daarna altijd "Iedereen". */
  const presets: AgeGroupOption[] = [
    ...groups,
    { key: "open", label: tAge("groupOpen"), minAge: null, maxAge: null, color: "grey" },
  ];

  const colorOf = (slot: SlotAgeLimits): SlotColor => slotColor(slot, custom);

  /** Welke legenda-regel bij een slot hoort. Een slot met grenzen maar zonder passende groep is "Andere leeftijd". */
  function labelOf(slot: SlotAgeLimits): SlotAgeLabel {
    const color = colorOf(slot);
    if (formatAgeLimits(slot) === null) return { key: "open", label: tAge("groupOpen"), color: "grey" };
    if (isCustom) {
      const match = matchingAgeGroup(slot, custom);
      return match
        ? { key: match.name, label: match.name, color: match.color }
        : { key: "other", label: tAge("groupOther"), color: "grey" };
    }
    const kind = DEFAULT_AGE_GROUPS.find((g) => g.color === color);
    return kind
      ? { key: kind.key, label: tAge(kind.nameKey), color }
      : { key: "other", label: tAge("groupOther"), color: "grey" };
  }

  return {
    groups,
    presets,
    isCustom,
    isLoading,
    colorOf,
    labelOf,
    toneClass: (slot: SlotAgeLimits) => AGE_COLOR_TONE[colorOf(slot)],
    frameClass: (slot: SlotAgeLimits) => AGE_COLOR_FRAME[colorOf(slot)],
  };
}
