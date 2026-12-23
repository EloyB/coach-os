/** Hoe een slot eruitziet als er een persoon of groep wordt toegewezen. */
export interface SlotAssignMode {
  /** Past de eenheid nog (capaciteit en leeftijd)? */
  fits: boolean;
  preference?: string;
  /** Het slot werd eerder door deze eenheid geweigerd. */
  declined: boolean;
}

/** Rand, achtergrond en cursor van een slot. De kaart is wit; alleen toewijs-modus kleurt hem naar de voorkeur. */
export function slotFrameClass(assignMode: SlotAssignMode | null): string {
  if (!assignMode) return "cursor-pointer border-gray-200 bg-white hover:shadow-md";
  if (!assignMode.fits) return "cursor-not-allowed border-gray-200 bg-gray-50 opacity-60";
  const tone =
    assignMode.preference === "Preferred"
      ? "border-green-300 bg-green-50"
      : assignMode.preference === "Available"
        ? "border-blue-300 bg-blue-50"
        : "border-gray-200 bg-white";
  return `cursor-pointer ring-2 ring-tennis-green/30 ring-offset-1 ${tone}`;
}
