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

/**
 * De groepen voor een organisatie die er zelf geen instelde: de kleuren van de tennisladder voor jeugd.
 * Namen staan onder "slotAge" in nl.json.
 */
export const DEFAULT_AGE_GROUPS = [
  { key: "white", nameKey: "groupWhite", minAge: 3, maxAge: 5, color: "white" },
  { key: "blue", nameKey: "groupBlue", minAge: 5, maxAge: 7, color: "blue" },
  { key: "red", nameKey: "groupRed", minAge: 7, maxAge: 9, color: "red" },
  { key: "orange", nameKey: "groupOrange", minAge: 9, maxAge: 10, color: "orange" },
  { key: "green", nameKey: "groupGreen", minAge: 10, maxAge: 12, color: "green" },
  { key: "yellow", nameKey: "groupYellow", minAge: 12, maxAge: null, color: "yellow" },
] as const;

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
 * Kleur van een slot: die van de groep met dezelfde grenzen, grijs als er geen is. Heeft de organisatie
 * geen eigen groepen, dan gelden de standaardgroepen.
 */
export function slotColor(slot: SlotAgeLimits, customGroups: readonly AgeGroup[]): SlotColor {
  const groups: readonly { minAge: number | null; maxAge: number | null; color: SlotColor }[] =
    customGroups.length > 0 ? customGroups : DEFAULT_AGE_GROUPS;
  return matchingAgeGroup(slot, groups)?.color ?? "grey";
}
