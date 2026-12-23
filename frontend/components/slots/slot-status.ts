export type SlotStatus = "concept" | "offered" | "confirmed" | "empty";

/**
 * Status van een slot volgt de bevestigings-lifecycle. Bij een gemengd slot wint de meest urgente status
 * (Concept > Aangeboden > Bevestigd), zodat "hier moet je nog iets doen" nooit verborgen raakt.
 */
export function getSlotStatus(flags: {
  hasProposed: boolean;
  hasAwaiting: boolean;
  hasConfirmed: boolean;
}): SlotStatus {
  if (flags.hasProposed) return "concept";
  if (flags.hasAwaiting) return "offered";
  if (flags.hasConfirmed) return "confirmed";
  return "empty";
}

export const SLOT_STATUS_STYLE: Record<
  SlotStatus,
  { dot: string; text: string; labelKey: "legendConcept" | "legendOffered" | "legendConfirmed" | "legendEmpty" }
> = {
  concept: { dot: "bg-amber-400", text: "text-amber-700", labelKey: "legendConcept" },
  offered: { dot: "bg-blue-400", text: "text-blue-700", labelKey: "legendOffered" },
  confirmed: { dot: "bg-tennis-green", text: "text-green-700", labelKey: "legendConfirmed" },
  empty: { dot: "bg-gray-300", text: "text-gray-400", labelKey: "legendEmpty" },
};
