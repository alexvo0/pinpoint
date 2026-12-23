/** An answer to pick when logging: the theatre of a musical, the stand of a track. `from` is the first year of a car generation. */
export type Choice = { name: string; city?: string; wikidata?: string; from?: number };
/** What the back-end added, for one thing (`log_choices_of()`). */
export type AddedChoice = Choice & { id: string; field: string; everywhere: boolean };

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f'’`]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const sameChoice = (a: Choice, b: Choice) =>
  (!!a.wikidata && a.wikidata === b.wikidata) || (a.from != null && b.from != null ? a.from === b.from : plain(a.name) === plain(b.name) && plain(a.city ?? "") === plain(b.city ?? ""));
/** Every word typed is in the name or the city, like the search in the database. */
export const matchesChoice = (c: Choice, q: string) => { const t = plain(`${c.name} ${c.city ?? ""}`); return plain(q).split(" ").every((w) => t.includes(w)); };
export const isNamed = (c: Choice, q: string) => plain(c.name) === plain(q);
export const uniqueChoices = (all: Choice[]) => all.filter((c, i) => all.findIndex((x) => sameChoice(x, c)) === i);

/** An option as the register, a category or a thing writes it: a text, a place with its city, or a car generation. */
export function readChoice(v: unknown): Choice | null {
  if (typeof v === "string") return v.trim() ? { name: v.trim() } : null;
  if (typeof v === "number") return { name: `from ${v}`, from: v };
  if (!v || typeof v !== "object") return null;
  const o = v as { name?: unknown; city?: unknown; wikidata?: unknown; from?: unknown };
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (typeof o.from === "number") return { name: `from ${o.from}${name ? ` (${name})` : ""}`, from: o.from };
  return name ? { name, ...(typeof o.city === "string" && o.city ? { city: o.city } : {}), ...(typeof o.wikidata === "string" ? { wikidata: o.wikidata } : {}) } : null;
}
export const readChoices = (v: unknown): Choice[] => (Array.isArray(v) ? v : []).flatMap((x) => readChoice(x) ?? []);
/** How a log keeps it: a venue with its city, a generation as its first year, anything else as text. */
export const choiceValue = (field: string, c: Choice) =>
  field === "venue" ? { name: c.name, ...(c.city ? { city: c.city } : {}), ...(c.wikidata ? { wikidata: c.wikidata } : {}) } : c.from ?? c.name;
