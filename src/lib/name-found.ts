// What an answer of Wikidata means for a name that waits: which kind of ours it is, and from which year.
import { sameWords } from "./own-lists.ts";
import { plain } from "./list-words.ts";
import type { FoundName } from "@/lib/admin-types";

type Claim = { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } };
export type Entity = { id: string; labels?: Record<string, { value: string }>; claims?: Record<string, Claim[]> };
/** What it is an instance of (P31), or which form it has (P7937). */
export const KINDS_THERE: Record<string, string[]> = {
  musical: ["Q2743"], play: ["Q25379", "Q116476516"], opera: ["Q1344", "Q170384", "Q58483083"], film: ["Q11424", "Q24869", "Q202866", "Q506240"], book: ["Q571", "Q8261", "Q47461344", "Q7725634", "Q277759"], series: ["Q5398426", "Q1259759", "Q581714", "Q117467246"],
  video_game: ["Q7889"], artist: ["Q215380", "Q5741069", "Q2088357", "Q105756498", "Q9212979", "Q56816954"], car: ["Q3231690", "Q59773381"], airline: ["Q46970"],
};
/** Kinds of one category: a play in a file of musicals. */
const BESIDE: Record<string, string[]> = { musical: ["play", "opera"], play: ["musical", "opera"], opera: ["musical", "play"] };
const MUSIC = new Set(["Q177220", "Q639669", "Q488205", "Q36834", "Q130857", "Q2252262", "Q183945", "Q753110"]);
const DATES: Record<string, string[]> = { musical: ["P1191", "P577", "P571"], play: ["P1191", "P577", "P571"], opera: ["P1191", "P577", "P571"], series: ["P580", "P577"] };

const ids = (e: Entity, p: string) => (e.claims?.[p] ?? []).filter((c) => c.rank !== "deprecated").flatMap((c) => { const v = c.mainsnak?.datavalue?.value as { id?: string } | undefined; return v?.id ? [v.id] : []; });
/** The first year: a musical has a premiere in each country. */
const yearOf = (e: Entity, type: string, now: number): number | null => {
  for (const p of DATES[type] ?? ["P577", "P571"]) {
    const all = (e.claims?.[p] ?? []).filter((c) => c.rank !== "deprecated").flatMap((c) => { const v = c.mainsnak?.datavalue?.value as { time?: string; precision?: number } | undefined, m = /^\+(\d{4})/.exec(v?.time ?? ""); return m && (v?.precision ?? 0) >= 9 ? [Number(m[1])] : []; });
    if (all.length) { const y = Math.min(...all); return y >= 1000 && y <= now + 2 ? y : null; }
  }
  return null;
};
const isKind = (e: Entity, type: string) => {
  const is = [...ids(e, "P31"), ...ids(e, "P7937")];
  if (is.some((x) => KINDS_THERE[type]?.includes(x))) return true;
  return type === "artist" && is.includes("Q5") && ids(e, "P106").some((x) => MUSIC.has(x));
};
/** Its real name, when that is what somebody meant to type ("The Bands Visit"). "Soldaat van Oranje" stays that, not "Soldier of Orange". */
const nameOf = (e: Entity, typed: string): string | undefined => {
  const all = [e.labels?.en, e.labels?.mul, ...Object.values(e.labels ?? {})].flatMap((l) => l?.value ?? []);
  return all.find((n) => plain(n) === plain(typed)) ?? all.find((n) => plain(n).replace(/ /g, "") === plain(typed).replace(/ /g, "") || sameWords(typed, n));
};
/** The first of the kind we ask about, else one of a kind beside it. They come in the order Wikidata found them. */
export function readFound(all: Entity[], typed: string, type: string, now: number): FoundName | null {
  for (const kind of [type, ...(BESIDE[type] ?? [])]) {
    const e = all.find((x) => /^Q[1-9]\d{0,8}$/.test(x.id) && isKind(x, kind)), name = e && nameOf(e, typed);
    if (e) return { qid: e.id, type: kind, ...(name && { name }), ...(kind !== "artist" && kind !== "airline" && { year: yearOf(e, kind, now) }) };
  }
  return null;
}
