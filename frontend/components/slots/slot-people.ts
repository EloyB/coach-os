/**
 * Zoveel pillen passen er in een slot zonder vaste hoogte (de mobiele kaart). Bij meer personen is de laatste pil
 * "+N meer", dus dan staan er MAX_PILLS - 1 namen (de volledige lijst staat in de dialog).
 */
export const MAX_PILLS = 4;

/** Hoogte (px) van een tegel zonder de personen: band, opvulling, tijdregel en baanregel. */
const TILE_CHROME_PX = 102;
/** Hoogte (px) van één rij pillen, met tussenruimte. */
const PILL_ROW_PX = 30;
/** Pillen naast elkaar in een brede tegel; in een smalle tegel is dat er één. */
const PILLS_PER_ROW_WIDE = 2;

/**
 * Hoeveel pillen (de "+N meer"-pil meegerekend) in een tegel met vaste hoogte passen. Zonder hoogte (een kaart die
 * meegroeit) is dat MAX_PILLS. Zo wordt er nooit een pil afgekapt: wat niet past, gaat in "+N meer".
 */
export function pillCapacity(height: number | undefined, isNarrow: boolean): number {
  if (height === undefined) return MAX_PILLS;
  const rows = Math.max(1, Math.floor((height - TILE_CHROME_PX) / PILL_ROW_PX));
  return rows * (isNarrow ? 1 : PILLS_PER_ROW_WIDE);
}

/** De personen die met naam getoond worden, en hoeveel er in "+N meer" vallen (0 = geen overloop). */
export function splitPeople<T>(people: readonly T[], capacity: number): { visible: T[]; hidden: number } {
  if (people.length <= capacity) return { visible: [...people], hidden: 0 };
  const visible = people.slice(0, Math.max(0, capacity - 1));
  return { visible, hidden: people.length - visible.length };
}

/** "Ive Adriaansen" wordt "Ive A.": voornaam en de eerste letter van de laatste naamdeel, zodat het in een smalle tegel past. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name.trim();
  const last = parts[parts.length - 1];
  return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}
