/**
 * What somebody tracks on a list of cars or race tracks (Alex, 25 Dec 2026). It is asked when they follow it, one per list.
 * `null` is the ordinary tick, the first of `entity_types.ways`; the other one is kept in `way_ticks`.
 */
export type Way = "spotted" | "driven";
export type WayOption = { way: Way | null; label: string; /** What it means, below it. */ line: string };

const OPTIONS: Record<string, WayOption[]> = {
  "driven,spotted": [{ way: null, label: "Driven", line: "Cars you have driven" }, { way: "spotted", label: "Spotted", line: "Cars you have seen" }],
  "visited,driven": [{ way: null, label: "Visited", line: "Tracks you have been to" }, { way: "driven", label: "Driven", line: "Tracks you have driven on" }],
};
/** The two to choose from, or null when a list of this category has nothing to ask. */
export const wayOptions = (ways: string[] | null | undefined): WayOption[] | null => (ways && OPTIONS[ways.join()]) || null;
export const isWay = (v: unknown): v is Way => v === "spotted" || v === "driven";

/** The words a list can use for a tick (lists.tick_word). Only the word beside the count: it counts the same. */
export const TICK_WORDS = ["visited", "seen", "done", "read", "tried", "climbed", "driven", "spotted", "flown", "owned", "played"] as const;

/** What somebody can fill in for something spotted (Alex, 26 Dec 2026). */
export const spottedFields = <F extends { key: string }>(fields: F[]): F[] => fields.filter((f) => ["date", "photos", "note"].includes(f.key));
