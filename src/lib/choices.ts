/** An answer to pick when logging: the theatre of a musical, the stand of a track. `from` is the first year of a car generation. */
export type Choice = {
  name: string; city?: string; wikidata?: string; from?: number;
  /** A venue or artist that is a thing of ours: logging there ticks it too. */ id?: string;
  /** The city or country of a place we don't have, by its id. */ in?: string;
  // Only while picking, never kept in a log: its category, an old name that was typed, and the line below the name.
  type?: string; was?: string; line?: string;
  /** Other words for it that people typed ("Circle" for Dress circle). */ also?: string[];
};
/** What the back-end added, for one thing (`log_choices_of()`) or a whole category (`choices_everywhere()`). With `typed` it is no answer of its own, but other words for the one it holds. */
export type AddedChoice = Choice & { id: string; field: string; everywhere: boolean; typed?: string };

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f'’`]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const sameChoice = (a: Choice, b: Choice) =>
  a.id && b.id ? a.id === b.id : (!!a.wikidata && a.wikidata === b.wikidata) || (a.from != null && b.from != null ? a.from === b.from : plain(a.name) === plain(b.name) && plain(a.city ?? "") === plain(b.city ?? ""));
const holds = (text: string, q: string) => { const t = plain(text); return plain(q).split(" ").every((w) => t.includes(w)); };
/** Other words for it that fit what is typed, when its own name doesn't say them exactly. */
export const alsoSaid = (c: Choice, q: string) => (plain(c.name) === plain(q) ? undefined : c.also?.find((a) => plain(a) === plain(q)) ?? (holds(c.name, q) ? undefined : c.also?.find((a) => holds(a, q))));
/** Every word typed is in the name or the city, like the search in the database, or in other words for it. */
export const matchesChoice = (c: Choice, q: string) => holds(`${c.name} ${c.city ?? ""}`, q) || !!alsoSaid(c, q);
export const isNamed = (c: Choice, q: string) => [c.name, c.was, ...(c.also ?? [])].some((n) => !!n && plain(n) === plain(q));
export const uniqueChoices = (all: Choice[]) => all.filter((c, i) => all.findIndex((x) => sameChoice(x, c)) === i);

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
/** An option as the register, a category or a thing writes it: a text, a place with its city, or a car generation. */
export function readChoice(v: unknown): Choice | null {
  if (typeof v === "string") return v.trim() ? { name: v.trim() } : null;
  if (typeof v === "number") return { name: `from ${v}`, from: v };
  if (!v || typeof v !== "object") return null;
  const o = v as { name?: unknown; city?: unknown; wikidata?: unknown; from?: unknown; id?: unknown; in?: unknown };
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (typeof o.from === "number") return { name: `from ${o.from}${name ? ` (${name})` : ""}`, from: o.from };
  return name ? { name, ...(typeof o.city === "string" && o.city ? { city: o.city } : {}), ...(typeof o.wikidata === "string" ? { wikidata: o.wikidata } : {}), ...(isId(o.id) ? { id: o.id } : {}), ...(isId(o.in) ? { in: o.in } : {}) } : null;
}
export const readChoices = (v: unknown): Choice[] => (Array.isArray(v) ? v : []).flatMap((x) => readChoice(x) ?? []);
/** Puts other words for an answer with that answer. */
export const withAlso = (all: Choice[], added: AddedChoice[]): Choice[] => {
  const words = added.flatMap((a) => { const c = a.typed ? readChoice(a) : null; return c ? [{ c, typed: a.typed! }] : []; });
  return words.length ? all.map((c) => { const also = words.filter((w) => sameChoice(w.c, c)).map((w) => w.typed); return also.length ? { ...c, also } : c; }) : all;
};
/** How a log keeps it: a venue with its city and its id, a generation as its first year, anything else as text. */
export const choiceValue = (field: string, c: Choice) =>
  field === "venue" ? { name: c.name, ...(c.city ? { city: c.city } : {}), ...(c.wikidata ? { wikidata: c.wikidata } : {}), ...(c.id ? { id: c.id } : c.in ? { in: c.in } : {}) } : c.from ?? c.name;
/** The artists you saw at a festival. */
export const actsValue = (all: Choice[]) => all.map((c) => ({ name: c.name, ...(c.id ? { id: c.id } : {}) }));
