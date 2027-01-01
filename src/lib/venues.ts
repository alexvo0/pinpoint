import type { FieldDef } from "@/lib/data";
import { category, headingOf, type ListLook } from "./categories.ts";

/**
 * What happens at a venue is said by the lists of ours it is on (`venue_uses()`), as keys of categories: "basketball", "artist"
 * (concerts). A log keeps what somebody saw there in `fields.saw`, and counts only on the lists about that (`settle_saw()`).
 */
export const SOMETHING_ELSE = "else";
const CONCERT = "artist";
/** At an event that is on our runs and on another list of ours: the London Marathon. A run without an answer is one they took part in. */
export const TOOK_PART = "took_part", WATCHED = "watched";

/** As an answer: "Concert", "Theatre", "Ice hockey". */
export const sawText = (key: string): string => (key === SOMETHING_ELSE ? "Something else" : key === TOOK_PART ? "Took part" : key === WATCHED ? "Watched" : key === CONCERT ? "Concert" : headingOf(key));
/** As what happens somewhere: "Basketball, Ice hockey, Concerts". */
export const usesText = (uses: string[]): string | null => uses.map(headingOf).join(", ") || null;
export const readSaw = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((k): k is string => typeof k === "string" && /^[a-z0-9_]{1,40}$/.test(k)).slice(0, 12);

/** Only a venue with several categories asks what somebody saw, with those as the answers. */
export function askSaw(fields: FieldDef[], uses: string[] | null | undefined): FieldDef[] {
  if (!fields.some((f) => f.key === "saw")) return fields;
  if (!uses || uses.length < 2) return fields.filter((f) => f.key !== "saw" && f.key !== "acts");
  if (uses.includes(WATCHED)) return fields.map((f) => (f.key === "saw" ? { ...f, choices: [{ name: TOOK_PART }, { name: WATCHED }] } : f));
  return fields.map((f) => (f.key === "saw" ? { ...f, choices: [...uses, SOMETHING_ELSE].map((name) => ({ name })) } : f));
}
/** Nobody has a seat at a run: whoever asks for a time, or knows that it is one, leaves that out. */
export const askRun = (fields: FieldDef[], run = false): FieldDef[] => (run || fields.some((f) => f.key === "finish_time") ? fields.filter((f) => f.key !== "stand") : fields);
/** Who watched has no time. Who they saw is asked once it was a concert, or when it is filled in. At a festival it always is. */
export const isAsked = (f: FieldDef, all: FieldDef[], saw: string[], filled: boolean): boolean =>
  f.key === "finish_time" || f.key === "division" ? filled || !saw.includes(WATCHED) : f.key !== "acts" || filled || saw.includes(CONCERT) || !all.some((x) => x.key === "saw");

/** No clubs play at a concert hall or theatre. A venue we know nothing about may still have some. */
export const withoutSports = (uses: string[] | null | undefined): boolean => !!uses?.length && uses.every((k) => k === CONCERT || k === "musical");

/** A concert hall or theatre without sports has the icon of that, instead of a stadium. */
export function venueLook(uses: string[] | null | undefined): ListLook | null {
  if (!uses?.length || !withoutSports(uses)) return null;
  const { icon, hue } = category(uses[0]);
  return { icon, hue };
}
