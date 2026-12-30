/** The distances of a run, as `category_types` has them. Each distance is a run of its own. */
export const DISTANCES = ["10 km", "10 miles", "Half marathon", "Marathon", "Ultramarathon", "Other"] as const;

/** What the name of a run says about its distance. Null when it doesn't say. The same as `run_distance()` in the database. */
export function runDistance(name: string): (typeof DISTANCES)[number] | null {
  const n = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\b(half|halve|21 ?km?)\b|halfmarathon|halbmarathon|semi-?marathon|media marat|mezza marat|meia marat/.test(n)) return "Half marathon";
  if (/ultra|\b(50|100) ?(km?|miles?)\b/.test(n)) return "Ultramarathon";
  if (/\b10 ?km?\b/.test(n)) return "10 km";
  if (/\b10 ?miles?\b/.test(n)) return "10 miles";
  return /marath?on/.test(n) ? "Marathon" : null;
}
