/** Words of our sources for an answer that is called something else here, or null for one that is no answer (Alex, 31 December 2026). */
export const SAME_ANSWERS: Record<string, Record<string, string | null>> = {
  museum_type: {
    War: "Military", House: "Historic house", Maritime: "Ships", Trains: "Transport", Costumes: "Fashion", "Art and history": "Art",
    Chocolate: null, "City gate": null, Comics: null, Film: null, Fort: null, Medicine: null,
  },
};

/** The details of a thing with one word per answer. */
export function oneAnswer<T extends Record<string, unknown>>(attributes: T): T {
  const out: Record<string, unknown> = { ...attributes };
  for (const [key, same] of Object.entries(SAME_ANSWERS)) {
    const was = out[key];
    if (typeof was !== "string" || !(was in same)) continue;
    if (same[was] === null) delete out[key];
    else out[key] = same[was];
  }
  return out as T;
}
