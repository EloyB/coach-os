/**
 * Leeftijdsgrenzen van een weekslot (#418). Spiegelt SlotAgeRules in de backend: beide grenzen zijn
 * optioneel en inclusief, en een onbekende leeftijd past altijd. De leeftijd geldt op de startdatum
 * van de reeks.
 */
import type { AgeGroupColor, SlotColor } from "./slot-age-colors";

export interface SlotAgeLimits {
  minAge?: number | null;
  maxAge?: number | null;
}

export function slotFitsAge(slot: SlotAgeLimits, age: number | null): boolean {
  if (age === null) return true;
  return (
    (slot.minAge == null || age >= slot.minAge) &&
    (slot.maxAge == null || age <= slot.maxAge)
  );
}

/** Past het slot voor iedereen? Voor een groep moet het slot voor elk lid passen. */
export function slotFitsAll(slot: SlotAgeLimits, ages: (number | null)[]): boolean {
  return ages.every((age) => slotFitsAge(slot, age));
}

export function hasAgeLimits(slot: SlotAgeLimits): boolean {
  return slot.minAge != null || slot.maxAge != null;
}

/** Korte tekst voor in een slot: "3–6 jaar", "16+ jaar", "tot 12 jaar". Null zonder grenzen. */
export function formatAgeLimits(slot: SlotAgeLimits): string | null {
  const { minAge, maxAge } = slot;
  if (minAge == null && maxAge == null) return null;
  if (minAge != null && maxAge != null) return `${minAge}–${maxAge} jaar`;
  if (minAge != null) return `${minAge}+ jaar`;
  return `tot ${maxAge} jaar`;
}

/** Een leeftijdsgroep van de organisatie: een sjabloon voor nieuwe sloten, met de kleur die bij die leeftijden hoort. */
export interface AgeGroup {
  name: string;
  minAge: number | null;
  maxAge: number | null;
  color: AgeGroupColor;
}

/** De groepen voor een organisatie die er zelf geen instelde. Namen staan onder "slotAge" in nl.json. */
export const DEFAULT_AGE_GROUPS = [
  { key: "kids", nameKey: "groupKids", minAge: 3, maxAge: 6, color: "emerald" },
  { key: "teens", nameKey: "groupTeens", minAge: 13, maxAge: 17, color: "pink" },
  { key: "adults", nameKey: "groupAdults", minAge: 16, maxAge: null, color: "indigo" },
] as const;

/**
 * Kleur voor een organisatie zonder eigen groepen, afgeleid uit de grenzen zelf: tot en met 12 jaar jeugd,
 * tot en met 17 tieners, vanaf 16 jaar volwassenen. Zonder grenzen of met een gemengde range (bv. 8-20)
 * is het slot grijs; de exacte cijfers staan altijd in het label.
 */
function defaultSlotColor(slot: SlotAgeLimits): SlotColor {
  const { minAge, maxAge } = slot;
  if (maxAge != null && maxAge <= 12) return "emerald";
  if (maxAge != null && maxAge <= 17) return "pink";
  if (minAge != null && minAge >= 16) return "indigo";
  return "grey";
}

/**
 * De groep met precies dezelfde grenzen als het slot, of undefined. Een groep is enkel een sjabloon:
 * het slot bewaart zijn eigen grenzen en verwijst niet naar de groep.
 */
export function matchingAgeGroup<T extends { minAge: number | null; maxAge: number | null }>(
  slot: SlotAgeLimits,
  groups: readonly T[],
): T | undefined {
  return groups.find((g) => g.minAge === (slot.minAge ?? null) && g.maxAge === (slot.maxAge ?? null));
}

/**
 * Kleur van een slot. Heeft de organisatie eigen groepen, dan die van de groep met dezelfde grenzen
 * (grijs als er geen is); anders de afgeleide kleur van de standaardgroepen.
 */
export function slotColor(slot: SlotAgeLimits, customGroups: readonly AgeGroup[]): SlotColor {
  if (customGroups.length === 0) return defaultSlotColor(slot);
  return matchingAgeGroup(slot, customGroups)?.color ?? "grey";
}
