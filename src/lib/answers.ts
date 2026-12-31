import { detailLabel, factText, type FieldValue } from "./facts.ts";

// What a detail of a thing can say is one table, `detail_answers`: people pick "Indoor", they never type it (Alex, 31 Dec 2026).

/** One detail: what it can say (null when anything goes), and whether the form for a missing thing asks it. */
export type SetDetail = { key: string; kind: "pick" | "text" | "number"; asked: boolean; answers: string[] | null };
/** By kind of thing, or by category when only that has it: the level of a tennis tournament. */
export type SetAnswers = Record<string, SetDetail[]>;
/** A detail as a form asks it. */
export type Asked = Pick<SetDetail, "key" | "kind" | "answers"> & { label: string };

const BOTH = "Both";
/** The details that the form for a missing thing asks: of its kind, and of the category of the list. Never a must. */
export function askedOn(all: SetAnswers, kind: string, under: string | null): Asked[] {
  return [...(all[kind] ?? []), ...(under && under !== kind ? all[under] ?? [] : [])].filter((d) => d.asked).slice(0, 3)
    // "Level (tennis)" says for which list it is, which the list itself does here.
    .map(({ key, kind: input, answers }) => ({ key, kind: input, answers, label: detailLabel(`a.${key}`, kind).replace(/ \(.*\)$/, "") }));
}
/** The sort of festival a catalogue of them is about, by its address: "Film", or null where there are several (Alex, 31 Dec 2026). */
export const festivalSort = (slug: string): string | null => (/^music-festivals/.test(slug) ? "Music" : /^film-festivals/.test(slug) ? "Film" : null);
/** Film festivals never asks for the sort, nor for the music. Cultural festivals asks which of its own sorts it is. */
export function askedOfFestival(asks: Asked[], slug: string): Asked[] {
  const sort = festivalSort(slug), cultural = /^cultural-festivals/.test(slug);
  return asks.filter((a) => (a.key === "festival_type" ? !sort : a.key !== "music" || (sort !== "Film" && !cultural)))
    .map((a) => (a.key === "festival_type" && cultural ? { ...a, answers: a.answers?.filter((x) => x !== "Music" && x !== "Film") ?? null } : a));
}
/** The answers to pick from for a detail ("a.setting"), or null when it is typed. */
export function answersFor(all: SetAnswers, type: string, field: string): string[] | null {
  const key = field.replace(/^a\./, ""), of = all[type]?.find((d) => d.key === key) ?? (type === "event" ? all.tennis_tournament?.find((d) => d.key === key) : undefined);
  return of?.kind === "pick" && of.answers?.length ? of.answers : null;
}
/** What it says now, as one of the answers: a track that is indoor and outdoor says "Both". */
export function answerText(v: FieldValue | undefined, answers: string[] | null): string {
  if (Array.isArray(v) && v.length > 1 && answers?.includes(BOTH) && answers.every((a) => a === BOTH || v.includes(a))) return BOTH;
  const text = factText(v);
  return answers?.find((a) => a.toLowerCase() === text.toLowerCase()) ?? text;
}
/** An answer as it is kept. "Both" is each of the others, so a filter finds the thing under either. */
export function answerValue(text: string, answers: string[]): FieldValue {
  const t = text.trim();
  return !t ? null : t === BOTH && answers.includes(BOTH) ? answers.filter((a) => a !== BOTH) : t;
}
