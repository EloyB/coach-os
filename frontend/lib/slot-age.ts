/**
 * Leeftijdsgrenzen van een weekslot (#418). Spiegelt SlotAgeRules in de backend: beide grenzen zijn
 * optioneel en inclusief, en een onbekende leeftijd past altijd. De leeftijd geldt op de startdatum
 * van de reeks.
 */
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

export type SlotAgeGroup = "kids" | "teens" | "adults" | "open";

/**
 * Indeling voor de kleur van een slot, afgeleid uit de grenzen zelf (niet instelbaar):
 * tot en met 12 jaar jeugd, tot en met 17 tieners, vanaf 16 jaar volwassenen. Zonder grenzen of een
 * gemengde range (bv. 8–20) is het slot "open"; de exacte cijfers staan altijd in het label.
 */
export function slotAgeGroup(slot: SlotAgeLimits): SlotAgeGroup {
  const { minAge, maxAge } = slot;
  if (maxAge != null && maxAge <= 12) return "kids";
  if (maxAge != null && maxAge <= 17) return "teens";
  if (minAge != null && minAge >= 16) return "adults";
  return "open";
}

/** Vaste leeftijdssjablonen voor nieuwe sloten in de wizard. De groep volgt uit de grenzen (zie slotAgeGroup). */
export const SLOT_AGE_PRESETS: readonly (SlotAgeLimits & { group: SlotAgeGroup })[] = [
  { group: "kids", minAge: 3, maxAge: 6 },
  { group: "teens", minAge: 13, maxAge: 17 },
  { group: "adults", minAge: 16, maxAge: null },
  { group: "open", minAge: null, maxAge: null },
];
