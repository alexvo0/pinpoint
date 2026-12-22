/** What the admin_* database functions return. Ids are strings. */
export type Ref = { id: string; name: string; type: string; country?: string | null; draft?: boolean };
export type FieldValue = string | number | null | (string | number | null)[] | Record<string, unknown>;
export type Fields = Record<string, FieldValue>;
export type Suggestion = {
  id: string; kind: "name" | "place" | "fact" | "double" | "missing" | "not_here" | "text" | "category" | "other";
  value: string; note: string | null; at: string; who: string | null;
  entity: { id: string; name: string; type: string; fields: Fields; logs: number; lists: string[] } | null;
  list: { id: string; name: string; description: string | null; type: string | null } | null;
};
export type WaitingList = { id: string; name: string; description: string | null; type: string | null; who: string | null; things: number; /** Checked before, and changed since. */ again: boolean };
/** Suggestions are the 100 oldest of each type; counts has them all. */
export type Queue = { suggestions: Suggestion[]; counts: { thing: boolean; kind: Suggestion["kind"]; n: number }[]; lists: WaitingList[] };
export type AdminListRow = {
  id: string; name: string; slug: string; type: string | null; live: boolean; review: string; by: string | null;
  imported: boolean; things: number; no_place: number; followers: number;
};
export type AdminList = {
  id: string; name: string; slug: string; description: string | null; default_order: string | null; live: boolean; review: string;
  type: string | null; imported: string | null; credit: string | null; owner: string | null;
  maker_org_id: string | null; based_on_org_id: string | null; based_on_note: string | null; based_on_url: string | null; org_approved_at: string | null;
  ranked: boolean; things: number; off: number; new: number; no_place: number; found: number;
  rows: { id: string; name: string; type: string; rank: number | null; draft: boolean }[];
};
export type AdminEntity = {
  id: string; type: string; status: string; source: string; source_ref: string | null; merged_into: string | null;
  fields: Fields; overrides: Fields; parts: boolean; logs: number; lists: { id: string; name: string; type: string | null }[];
};
export type Double = { a: string; b: string; name: string; km: number };
export type Edit = {
  id: string; action: string; title: string; detail: string | null; entity: string | null; list: string | null;
  at: string; undone: boolean; who: string | null;
};
export type Match = { name: string; exact: Ref[] | null; like: Ref[] | null };
export type Item = { id: string } | { name: string };
export type Option = { key: string; name: string };

/** A log detail as a category uses it: asked first, or behind a button. */
export type Detail = { key: string; place: "first" | "button"; label: string | null; options: unknown[] | null };
export type CategoryFields = {
  name: string; plural: string | null; icon: string | null; hue: string | null; logged: string; wishlisted: string;
  repeatable: boolean; shown_under: string | null; themes: string[]; details: Detail[];
};
/** fixed: the app or an import relies on it, so it cannot be merged away. */
export type AdminCategory = { key: string; fixed: boolean; things: number; lists: number; fields: CategoryFields };

/** One edit, as admin_decide() takes it. */
export type Op =
  | { op: "entity"; id: string; fields: Fields }
  | { op: "add"; list: string; items: Item[] }
  | { op: "remove"; list: string; entity: string }
  | { op: "merge"; from: string; into: string }
  | { op: "list"; id: string; fields: Fields };

export type Result = { ok: true; edit: string | null } | { ok: false; error: string };

/** Facts a category usually has, so an empty one can be filled in. Others show once a thing carries them. */
const FACTS: Record<string, [key: string, label: string, kind: "text" | "number"][]> = {
  climb: [["height_m", "Height in metres", "number"], ["area", "Area", "text"], ["known_for", "Known for", "text"]],
  stadium: [["capacity", "Seats", "number"]],
  race_track: [["town", "Town", "text"], ["length_km", "Length in km", "number"]],
  restaurant: [["city", "City", "text"], ["address", "Address", "text"], ["website", "Website", "text"]],
  festival: [["town", "Town", "text"], ["usual_month", "Usual month", "text"], ["first_year", "First year", "number"]],
  musical: [["first_year", "First year", "number"]],
  museum: [["area", "Area", "text"]],
  film: [["released", "Released", "text"]],
  book: [["author", "Author", "text"], ["year", "Year of the prize", "number"]],
};
const HIDDEN = new Set(["a.wikidata", "a.nearby_wikidata", "a.whs_refs", "a.approximate_position", "a.componentOf", "a.componentIdSource", "a.cca2", "a.cca3"]);

/** The facts to show for a thing: the usual ones of its category, then what else it carries as text or a number. */
export function factFields(type: string, fields: Fields): { key: string; label: string; number: boolean }[] {
  const usual = (FACTS[type] ?? []).map(([k, label, kind]) => ({ key: `a.${k}`, label, number: kind === "number" || typeof fields[`a.${k}`] === "number" }));
  const more = Object.keys(fields)
    .filter((k) => k.startsWith("a.") && !HIDDEN.has(k) && !usual.some((u) => u.key === k) && ["string", "number"].includes(typeof fields[k]))
    .sort()
    .map((k) => ({ key: k, label: k.slice(2).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), number: typeof fields[k] === "number" }));
  return [...usual, ...more];
}

/** "45.055, 6.03" to numbers; null when it is empty, undefined when it is not a place. */
export function parsePlace(text: string): [number, number] | null | undefined {
  if (!text.trim()) return null;
  const m = text.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!m) return undefined;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : undefined;
}
export const placeText = (v: FieldValue | undefined) => (Array.isArray(v) && v[0] != null ? `${v[0]}, ${v[1]}` : "");
