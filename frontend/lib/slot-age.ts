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
