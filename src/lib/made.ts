import type { ListCare, ListIdea, ListSuggestion, Sees } from "@/lib/own-lists";

/** One of the lists you made, on "Made by you". fresh: new followers in the last seven days. home: it is on your Home. */
export type MadeList = {
  id: string; name: string; slug: string; path: string | null; category: string | null; icon: string | null; hue: string | null; cover: string | null;
  sees: Sees; things: number; followers: number; fresh: number; home: boolean; state: "waiting" | "taken_down" | null; todo: ToDo[];
};
/** Something on your list that waits for an answer. */
export type ToDo = { key: string; says: string; /** Small behind it. */ by?: string | null } & (
  | { kind: "idea"; id: string; idea: ListIdea["kind"] } | { kind: "said"; id: string }
  | { kind: "closed" | "new"; thing: { id: string; name: string; type: string } } | { kind: "twice"; pair: [string, string] });

export type MadeCount = { lists: number; todo: number };
/** From so many followers on a list has something to look after, and stands on Home under "Made by you" as well. */
export const LOOKS_AFTER = 3;

const IDEA = { add: (w: string, n: string) => `${w} suggests ${n}`, off: (w: string, n: string) => `${w} would take off ${n}`, tip: (w: string, n: string) => `${w} wrote a note for ${n}` };
const SAID: Record<ListSuggestion["kind"], string> = { missing: "Missing", not_here: "Doesn’t belong", text: "The name or text", category: "The category", other: "Somebody says" };

/** Everything to answer on one list, ideas of people first. `shut` says how something is closed, in the words of src/lib/closed.ts. */
export function todosOf(ideas: ListIdea[] = [], said: ListSuggestion[] = [], look: ListCare = {}, shut: (closed: unknown, reopens: unknown) => string | null = () => null): ToDo[] {
  return [
    ...ideas.map((i) => ({ key: `idea ${i.id}`, kind: "idea" as const, id: i.id, idea: i.kind, says: IDEA[i.kind](i.who?.name.split(" ")[0] ?? "Somebody", i.name), by: i.note ?? i.place })),
    ...said.map((s) => ({ key: `said ${s.id}`, kind: "said" as const, id: s.id, says: `${SAID[s.kind]}: ${s.value}`, by: s.note })),
    ...(look.closed ?? []).map((t) => ({ key: `closed ${t.id}`, kind: "closed" as const, thing: t, says: t.name, by: shut(t.closed, t.reopens) ?? "Closed" })),
    ...(look.twice ?? []).map(([a, b]) => ({ key: `twice ${a.id} ${b.id}`, kind: "twice" as const, pair: [a.id, b.id] as [string, string], says: a.name === b.name ? `${a.name} may be on here twice` : `${a.name} and ${b.name} may be the same` })),
    ...(look.new ?? []).map((t) => ({ key: `new ${t.id}`, kind: "new" as const, thing: t, says: t.name, by: look.from ? `New on ${look.from.name}` : "New" })),
  ];
}
