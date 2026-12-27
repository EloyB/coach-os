/**
 * Kleuren van leeftijdsgroepen (#418). Bewust niet oranje of blauw: die horen bij de status van een slot.
 * De klassen staan voluit, zodat Tailwind ze vindt. "grey" is voor sloten zonder grenzen of zonder passende groep.
 */
export const AGE_GROUP_COLORS = ["emerald", "teal", "lime", "pink", "fuchsia", "violet", "indigo", "cyan"] as const;

export type AgeGroupColor = (typeof AGE_GROUP_COLORS)[number];
export type SlotColor = AgeGroupColor | "grey";

/** Band bovenaan een slot en kleurvlakje in de legenda. */
export const AGE_COLOR_TONE: Record<SlotColor, string> = {
  emerald: "bg-emerald-100 text-emerald-800",
  teal: "bg-teal-100 text-teal-800",
  lime: "bg-lime-100 text-lime-800",
  pink: "bg-pink-100 text-pink-800",
  fuchsia: "bg-fuchsia-100 text-fuchsia-800",
  violet: "bg-violet-100 text-violet-800",
  indigo: "bg-indigo-100 text-indigo-800",
  cyan: "bg-cyan-100 text-cyan-800",
  grey: "bg-gray-100 text-gray-600",
};

/** Lichte tint van de hele slotkaart: rand en achtergrond. */
export const AGE_COLOR_FRAME: Record<SlotColor, string> = {
  emerald: "border-emerald-200 bg-emerald-50",
  teal: "border-teal-200 bg-teal-50",
  lime: "border-lime-200 bg-lime-50",
  pink: "border-pink-200 bg-pink-50",
  fuchsia: "border-fuchsia-200 bg-fuchsia-50",
  violet: "border-violet-200 bg-violet-50",
  indigo: "border-indigo-200 bg-indigo-50",
  cyan: "border-cyan-200 bg-cyan-50",
  grey: "border-gray-200 bg-gray-50",
};

/** Stip in de lijst met leeftijdsgroepen in Instellingen. */
export const AGE_COLOR_DOT: Record<SlotColor, string> = {
  emerald: "bg-emerald-500",
  teal: "bg-teal-500",
  lime: "bg-lime-500",
  pink: "bg-pink-500",
  fuchsia: "bg-fuchsia-500",
  violet: "bg-violet-500",
  indigo: "bg-indigo-500",
  cyan: "bg-cyan-500",
  grey: "bg-gray-400",
};
