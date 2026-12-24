import type { DoubleCase } from "@/lib/doubles";
import type { Fields } from "@/lib/facts";

/** What the admin_* database functions return. Ids are strings. */
export type Ref = { id: string; name: string; type: string; country?: string | null; draft?: boolean };
export type Suggestion = {
  id: string; kind: "name" | "place" | "fact" | "double" | "missing" | "not_here" | "text" | "category" | "other" | "report";
  /** The detail a fact is about, as in Fields, or "photo". Older ones have none. */
  field: string | null;
  value: string; note: string | null; at: string; who: string | null;
  entity: { id: string; name: string; type: string; fields: Fields; logs: number; lists: string[];
    countries: { code: string; name: string }[]; /** Its countries follow from its parts. */ parts: boolean } | null;
  list: { id: string; name: string; description: string | null; type: string | null } | null;
};
/** What people typed at a detail of a log and nobody can pick yet, without who. `key` is the same answer however it was written. */
export type TypedAnswer = { entity: string; name: string; type: string; field: string; label: string; key: string; answer: string; people: number; at: string; /** Another thing in the category can have it too. */ shared: boolean };
/** Where a new answer shows: at this thing, at everything in its category, or only in the search. */
export type ChoiceScope = "thing" | "all" | "search";
export type WaitingList = { id: string; name: string; description: string | null; type: string | null; who: string | null; things: number; /** Checked before, and changed since. */ again: boolean; followers: number };
/** What the maker changed since the list was last checked, and the things on it that are not checked yet. */
export type ListChanges = { added: string[]; removed: string[]; fields: { key: string; was: unknown; now: unknown }[]; notes: { name: string; note: string | null }[]; reordered: boolean; new: { id: string; name: string }[] };
/** Suggestions are the 100 oldest of each type; counts has them all. */
export type Queue = { suggestions: Suggestion[]; counts: { thing: boolean; kind: Suggestion["kind"]; field: string | null; n: number }[]; lists: WaitingList[]; /** The 100 oldest. */ answers: TypedAnswer[]; /** Things that may be on here twice, one row per case. */ doubles: DoubleCase[] };
export type AdminListRow = {
  id: string; name: string; slug: string; type: string | null; live: boolean; review: string; by: string | null;
  imported: boolean; things: number; no_place: number; followers: number;
};
export type AdminList = {
  id: string; name: string; slug: string; description: string | null; default_order: string | null; follow_mode: string | null; follow_parts: string[] | null; live: boolean; review: string;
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
  name: string; plural: string | null; icon: string | null; hue: string | null; counted: string | null; logged: string; wishlisted: string;
  repeatable: boolean; shown_under: string | null; themes: string[]; details: Detail[];
};
/** fixed: the app or an import relies on it, so it cannot be merged away. */
export type AdminCategory = { key: string; fixed: boolean; things: number; lists: number; fields: CategoryFields };

/** One edit, as admin_decide() takes it. */
export type Op =
  | { op: "entity"; id: string; fields: Fields }
  | { op: "add"; list: string; items: Item[] }
  | { op: "remove"; list: string; entity: string }
  | { op: "list"; id: string; fields: Fields }
  | { op: "take_down"; id: string };

/** One answer in the table of doubles: `into` stays and `from` goes into it; without `into` they stay apart. */
export type Settled = { into: string | null; from: string[]; pairs: string[]; reports: string[]; /** Found by hand, for a report that only had a name. */ other?: string; reply: string };
export type Result = { ok: true; edit: string | null; /** Several at once; undone together. */ edits?: string[]; /** What did not work, while the rest did. */ note?: string } | { ok: false; error: string };
