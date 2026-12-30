/**
 * Kleuren van leeftijdsgroepen (#418): de kleuren van de tennisladder voor jeugd (wit, blauw, rood, oranje,
 * groen, geel) en een paar extra. De klassen staan voluit, zodat Tailwind ze vindt.
 * "grey" is voor sloten zonder grenzen of zonder passende groep.
 */
export const AGE_GROUP_COLORS = [
  "white", "blue", "red", "orange", "green", "yellow", "pink", "violet", "teal", "fuchsia",
] as const;

export type AgeGroupColor = (typeof AGE_GROUP_COLORS)[number];
export type SlotColor = AgeGroupColor | "grey";

/** Band bovenaan een slot en kleurvlakje in de legenda. */
export const AGE_COLOR_TONE: Record<SlotColor, string> = {
  white: "bg-white text-gray-700 border-b border-gray-200",
  blue: "bg-blue-100 text-blue-800",
  red: "bg-red-100 text-red-800",
  orange: "bg-orange-100 text-orange-800",
  green: "bg-green-100 text-green-800",
  yellow: "bg-yellow-100 text-yellow-800",
  pink: "bg-pink-100 text-pink-800",
  violet: "bg-violet-100 text-violet-800",
  teal: "bg-teal-100 text-teal-800",
  fuchsia: "bg-fuchsia-100 text-fuchsia-800",
  grey: "bg-gray-100 text-gray-600",
};

/** Lichte tint van de hele slotkaart: rand en achtergrond. */
export const AGE_COLOR_FRAME: Record<SlotColor, string> = {
  white: "border-gray-300 bg-white",
  blue: "border-blue-200 bg-blue-50",
  red: "border-red-200 bg-red-50",
  orange: "border-orange-200 bg-orange-50",
  green: "border-green-200 bg-green-50",
  yellow: "border-yellow-200 bg-yellow-50",
  pink: "border-pink-200 bg-pink-50",
  violet: "border-violet-200 bg-violet-50",
  teal: "border-teal-200 bg-teal-50",
  fuchsia: "border-fuchsia-200 bg-fuchsia-50",
  grey: "border-gray-200 bg-gray-50",
};

/** Stip in de lijst met leeftijdsgroepen in Instellingen. */
export const AGE_COLOR_DOT: Record<SlotColor, string> = {
  white: "bg-white ring-1 ring-gray-400",
  blue: "bg-blue-500",
  red: "bg-red-500",
  orange: "bg-orange-500",
  green: "bg-green-500",
  yellow: "bg-yellow-400",
  pink: "bg-pink-500",
  violet: "bg-violet-500",
  teal: "bg-teal-500",
  fuchsia: "bg-fuchsia-500",
  grey: "bg-gray-400",
};
