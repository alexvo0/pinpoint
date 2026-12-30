import type { AnswerRow, ChoiceScope, TypedAnswer } from "@/lib/admin-types";
import { readChoices, type Choice } from "./choices.ts";
import { close, plain } from "./list-words.ts";

/** What to do with an answer somebody typed when logging. */
export type Said = { answer: "same"; into: Choice } | { answer: "add"; name: string; city: string; scope: ChoiceScope } | { answer: "decline" };

const GENERIC = new Set(["the", "a", "an", "de", "het", "theatre", "theater"]);
const wordsOf = (s: string) => { const all = plain(s).split(" "), own = all.filter((w) => !GENERIC.has(w)); return (own.length ? own : all).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)); };
const initials = (w: string[]) => w.map((x) => (/^\d+$/.test(x) ? x : x[0])).join("");
const numbers = (w: string[]) => w.filter((x) => /\d/.test(x)).join(" ");

/** 2: written another way ("Dress circel", "GA"), 1: the words of one are in the other ("Circle", "Stalls row C"), 0: something else. */
export function closeness(typed: string, name: string): 0 | 1 | 2 {
  const a = wordsOf(typed), b = wordsOf(name);
  if (!a[0] || !b[0]) return 0;
  if (a.join("") === b.join("") || (b.length > 1 && a.join("") === initials(b))) return 2;
  // "Grandstand 5" is not "Grandstand 6", nor "Grandstand".
  if (numbers(b) && numbers(a) !== numbers(b)) return 0;
  if (a.length === b.length && a.every((w, i) => w === b[i] || (!/\d/.test(w) && close(w, b[i], 1)))) return 2;
  const inside = (x: string[], y: string[]) => x.every((w) => y.some((v) => v === w || (!/\d/.test(w) && close(w, v, 1))));
  return inside(a, b) || inside(b, a) ? 1 : 0;
}

const seat = (a: TypedAnswer) => a.wide && a.field === "stand";
/** What people can pick there, what comes close first, the closest on top. */
export function sorted(a: TypedAnswer): { near: Choice[]; rest: Choice[]; sure: Choice | null } {
  const all = readChoices(a.choices).map((c) => {
    const n = closeness(a.answer, c.name);
    // A stand with a number is another stand, a seat with one is in that area.
    return { c, n: n === 1 && !seat(a) && /\d/.test(a.answer) && !/\d/.test(c.name) ? 0 : n };
  });
  const two = all.filter((x) => x.n === 2), one = all.filter((x) => x.n === 1), best = two.length ? two : one;
  return { near: [...two, ...one].map((x) => x.c), rest: all.filter((x) => !x.n).map((x) => x.c), sure: best.length === 1 ? best[0].c : null };
}
/** Where a new one can be picked: seat areas everywhere, a theatre or series there and in the search, a stand only at its track. */
export const scopeOf = (a: TypedAnswer): ChoiceScope => (a.wide && !a.shared ? "all" : "thing");
/** The answer we fill in, or null when somebody has to choose. */
export function firstAnswer(a: TypedAnswer): Said | null {
  const { near, sure } = sorted(a);
  if (sure) return { answer: "same", into: sure };
  if (near.length) return null;
  if (seat(a) && /\d/.test(a.answer)) return { answer: "decline" };
  return a.people > 1 && a.field !== "venue" ? { answer: "add", name: a.answer, city: "", scope: scopeOf(a) } : null;
}
export const toSend = (a: TypedAnswer, said: Said): AnswerRow => ({ entity: a.entity, field: a.field, key: a.key, typed: a.answer, ...said });

/** "Seat areas", "Stands or seats", "Series". */
export const many = (label: string) => label.split(" or ").map((w) => (/s$/i.test(w) ? w : `${w}s`)).join(" or ");
export const peopleText = (n: number) => (n === 1 ? "1 person" : `${n} people`);
/** "Cabaret, Playhouse Theatre", "Cabaret and 2 more". */
export const placeOf = (a: TypedAnswer) => (a.things > 1 ? `${a.name} and ${a.things - 1} more` : [a.name, a.where].filter(Boolean).join(", "));
/** One table per detail, and per set of answers. */
export function tables(all: TypedAnswer[]): { key: string; rows: TypedAnswer[]; have: string[] }[] {
  return [...new Set(all.map((a) => `${a.field} ${a.root}`))].map((key) => {
    const rows = all.filter((a) => `${a.field} ${a.root}` === key);
    // The theatres and stands of one thing say nothing about the others.
    const have = rows[0].field === "venue" ? [] : readChoices((rows[0].choices as { everywhere?: boolean }[]).filter((c) => c.everywhere)).map((c) => c.name);
    return { key, rows, have };
  });
}
