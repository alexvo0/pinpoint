/**
 * Sports of which people finish a race, by the category of the list. All those races are of kind event; `attributes.sport` says
 * which sport it is, and a run says it by its distance. A list of them asks the finish time, and a tick on it means they took part.
 */
type Sport = { /** One of them: "Add a run". */ one: string; many: string; want: string; distances: readonly string[] | null };
const RUNNING = "running", TRIATHLONS = ["Sprint distance", "Olympic distance", "Middle distance", "Full distance", "Other"] as const;
/** The distances of a run, as `category_types` has them. Each distance is a run of its own. */
export const DISTANCES = ["10 km", "10 miles", "Half marathon", "Marathon", "Ultramarathon", "Other"] as const;
const SPORTS: Record<string, Sport> = {
  [RUNNING]: { one: "a run", many: "runs", want: "Want to run it", distances: DISTANCES },
  triathlon: { one: "a triathlon", many: "triathlons", want: "Want to do it", distances: TRIATHLONS },
  fitness_racing: { one: "a race", many: "races", want: "Want to do it", distances: null },
  climb: { one: "a sportive", many: "sportives", want: "Want to ride it", distances: null },
  swimming: { one: "a swim", many: "swims", want: "Want to swim it", distances: null },
  ski_resort: { one: "a ski marathon", many: "ski marathons", want: "Want to ski it", distances: null },
};
/** The Swedish Classic is of four sports. */
const ANY: Sport = { one: "a race", many: "races", want: "Want to do it", distances: null };
export const sportOf = (key: string | null | undefined): Sport => SPORTS[key ?? ""] ?? ANY;
/** "8 runs", where the kind would say events. Null for a list of events to watch. */
export const manyOf = (key: string | null | undefined, n = 2): string | null => { const s = SPORTS[key ?? ""]; return !s ? null : n === 1 ? s.one.replace(/^a /, "") : s.many; };
/** Of a thing: which sport it is, or null for what nobody takes part in. */
export const sportIn = (a: Record<string, unknown>): string | null => (typeof a.sport === "string" ? a.sport : a.distance ? RUNNING : null);
/** From short to long, for the pop-up behind "Distance". */
export const ALL_DISTANCES: readonly string[] = [...DISTANCES.slice(0, -1), ...TRIATHLONS];
/** What the name says about the distance. Null when it doesn't say, or when that sport has no such list. */
export const distanceIn = (sport: string, name: string): string | null =>
  sport === RUNNING ? runDistance(name) : sport !== "triathlon" ? null : /70\.3|\b(half|middle|113)\b/i.test(name) ? "Middle distance" : /ironman|\b(full|long|226)\b/i.test(name) ? "Full distance" : /sprint/i.test(name) ? "Sprint distance" : /olympi/i.test(name) ? "Olympic distance" : null;

/** What the name of a run says about its distance. Null when it doesn't say. The same as `run_distance()` in the database. */
export function runDistance(name: string): (typeof DISTANCES)[number] | null {
  const n = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\b(half|halve|21 ?km?)\b|halfmarathon|halbmarathon|semi-?marathon|media marat|mezza marat|meia marat/.test(n)) return "Half marathon";
  if (/ultra|\b(50|100) ?(km?|miles?)\b/.test(n)) return "Ultramarathon";
  if (/\b10 ?km?\b/.test(n)) return "10 km";
  if (/\b10 ?miles?\b/.test(n)) return "10 miles";
  return /marath?on/.test(n) ? "Marathon" : null;
}
