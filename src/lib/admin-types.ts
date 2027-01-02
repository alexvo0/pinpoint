import type { Choice } from "@/lib/choices";
import type { DoubleCase } from "@/lib/doubles";
import type { Fields, FieldValue } from "@/lib/facts";

/** What the admin_* database functions return. Ids are strings. */
export type Ref = { id: string; name: string; type: string; country?: string | null; draft?: boolean };
export type Suggestion = {
  id: string; /** Sent together with the others that have this number, and answered together. */ set: string | null; kind: "name" | "place" | "fact" | "double" | "missing" | "not_here" | "text" | "category" | "other" | "report";
  /** The detail a fact is about, as in Fields, or "photo". Older ones have none. */
  field: string | null;
  value: string; note: string | null; at: string; who: string | null;
  entity: { id: string; name: string; type: string; fields: Fields; logs: number; lists: string[];
    countries: { code: string; name: string }[]; /** Its countries follow from its parts. */ parts: boolean } | null;
  list: { id: string; name: string; description: string | null; type: string | null } | null;
};
/** What people typed at a detail of a log and nobody can pick yet, without who. `key` is the same answer however it was written. */
export type TypedAnswer = { entity: string; name: string; type: string; field: string; label: string; key: string; answer: string; people: number; at: string; /** Another thing in the category can have it too. */ shared: boolean;
  /** The same answers everywhere (seat areas, theatres), so this is one row for all things where it was typed. */ wide: boolean; things: number;
  /** What the category shares its answers with: groups the rows. */ root: number; /** The theatre, when it is one of ours. */ where: string | null;
  /** What people can pick there now. */ choices: unknown[] };
export type AnswerRow = { entity: string; field: string; key: string; typed: string } & ({ answer: "same"; into: Choice } | { answer: "add"; name: string; city: string; scope: ChoiceScope } | { answer: "decline" });
/** Where a new answer shows: at this thing, at everything in its category, or only in the search. */
export type ChoiceScope = "thing" | "all" | "search";
export type WaitingList = { id: string; name: string; description: string | null; type: string | null; who: string | null; things: number; /** Checked before, and changed since. */ again: boolean; followers: number };
/** What the maker changed since the list was last checked, and the things on it that are not checked yet. */
export type ListChanges = { added: string[]; removed: string[]; fields: { key: string; was: unknown; now: unknown }[]; notes: { name: string; note: string | null }[]; reordered: boolean; new: { id: string; name: string; doubts: Doubts | null }[] };
/** Why we doubt a new thing: a place without a spot, or things of ours that look like it. */
export type Doubts = { no_place: boolean; same: (Ref & { place: string | null })[] };
/** A new thing on a list we approved that we doubted, so it was not approved along with it. */
export type NewThing = { id: string; name: string; type: string; who: string | null; at: string; list: string; list_id: string; doubts: Doubts | null };
/** A place somebody missed on a list of ours and added. It counts for them already. */
export type MissingPlace = { id: string; list: string; list_id: string; type: string; name: string; city: string | null; country: string | null; lat: number; lng: number; people: number; /** Our own source has it too, though it was left out. */ ours: boolean; /** Somebody stood there. */ here: boolean; at: string; /** The same place, added by several people. */ things: string[]; /** The closest we have, within 3 km. */ near: { id: string; name: string; lat: number; lng: number; metres: number }[] };
/** What Wikidata says about a name. name: only when it is what somebody meant to type. type: which kind of ours it is. */
export type FoundName = { qid: string; type: string; name?: string; year?: number | null };
/** A name from a file that waits for one of our lists. things: the same name, brought in by several people. */
export type NewName = { list: string; list_id: string; type: string; name: string; people: number; things: string[]; /** Asked on Wikidata. */ looked: boolean; found: FoundName | null; /** Ours that it may be. sure: Wikidata says so. */ same: { id: string; name: string; type: string; sure: boolean | null }[] };
/** Our lists that take such names. */
export type NameList = { id: string; name: string; type: string };
export type NameAnswer = { list: string; things: string[]; answer: "add" | "have" | "move" | "leave"; into?: string; found?: FoundName | null };
/** Suggestions are the 100 oldest of each type; counts has them all. */
export type Queue = { suggestions: Suggestion[]; counts: { thing: boolean; /** set: several edits to one thing, which count as one. */ kind: Suggestion["kind"] | "set"; field: string | null; n: number }[]; lists: WaitingList[]; /** The 100 oldest. */ things: NewThing[]; /** The 100 oldest. */ answers: TypedAnswer[]; /** Things that may be on here twice, one row per case. */ doubles: DoubleCase[]; missing: MissingPlace[]; names: NewName[]; /** Only when names wait. */ nameLists: NameList[] };
/** One of all lists in the back-end, with what they can be filtered by. */
export type AdminListRow = {
  id: string; name: string; type: string | null; /** Its category: the heading it stands under in the app. */ under: string | null; icon: string | null; hue: string | null; themes: string[];
  live: boolean; review: string; /** An organisation, or the person who made it. */ by: string | null; /** Made by a person. */ people: boolean; imported: boolean;
  /** How many can be searched by name, for a catalogue that has such names. */ names?: number; things: number; followers: number; made: string;
  /** A catalogue. */ yours_first: boolean; /** Name of the bigger list. */ part_of: string | null; part_of_id: string | null; bigger: string | null;
  famous: boolean; quiet: boolean; popular: boolean; picked: boolean; yearly: boolean; show_total: boolean | null; takes_missing: boolean; /** The city it is about. */ city: string | null;
};
export type AdminList = {
  icon: string | null; hue: string | null;
  id: string; name: string; slug: string; /** What happens with what leaves it. */ left_rule: "shows" | "counts" | null; left_as: string | null; /** Months to look for a new version. */ renews: number[] | null; edition: number | null; description: string | null; words: string | null; default_order: string | null; tick_word: string | null; /** Somebody chose what is on it; off for everything of a kind, which carries no mark. */ picked: boolean; follow_mode: string | null; /** Its own category; null when it follows from its things. */ under: string | null; /** How many can be searched by name, for a catalogue that has such names. */ names?: number; /** Opens on what somebody logged. */ yours_first: boolean; show_total: boolean | null; /** Always shown in Explore, also inside another list. */ famous: boolean; /** Of a part: what a thing on it says ("Monument"). */ said_as: string | null; /** Of a part: its name on the page of the bigger list. */ short_name: string | null; /** The bigger list it stands in. */ part_of_id: string | null; /** When it stands in none: "none", the catalogue we would have to make for it, or not decided. */ bigger: string | null; /** New ones every year, such as the winners of a prize. */ yearly: boolean; /** Only a badge: not in Explore. */ quiet: boolean; /** Ours that it can stand in; null when lists stand in this one. */ could_be_in: { id: string; name: string }[] | null; follow_parts: string[] | null; live: boolean; review: string;
  type: string | null; imported: string | null; credit: string | null; owner: string | null;
  maker_org_id: string | null; based_on_org_id: string | null; based_on_note: string | null; based_on_url: string | null; org_approved_at: string | null;
  ranked: boolean; things: number; off: number; new: number; no_place: number; found: number;
  rows: { id: string; name: string; type: string; rank: number | null; draft: boolean }[];
};
export type AdminEntity = {
  id: string; type: string; status: string; source: string; source_ref: string | null; merged_into: string | null; /** The edit that removed it, to put it back. */ removed_by: string | null; /** Other things are inside it, so it can not be removed. */ inside: boolean;
  fields: Fields; overrides: Fields; parts: boolean; logs: number; /** Names of the cities it is in, or was in before somebody changed that. */ cities: Record<string, string>;
  photo: { path: string; size: number; format: "webp" | "jpg"; x: number; y: number; author: string | null; licence: string | null } | null; lists: { id: string; name: string; type: string | null }[];
};
export type Double = { a: string; b: string; name: string; km: number };
export type Edit = {
  id: string; action: string; title: string; detail: string | null; entity: string | null; list: string | null;
  at: string; undone: boolean; who: string | null; /** The new list or update that this put live. It is undone on its own page. */ draft: string | null;
};
export type Match = { name: string; exact: Ref[] | null; like: Ref[] | null };
export type Item = { id: string } | { name: string };
export type Option = { key: string; name: string };

/** A log detail as a category uses it: asked first, or behind a button. */
export type Detail = { key: string; place: "first" | "button"; label: string | null; options: unknown[] | null };
export type CategoryFields = {
  name: string; plural: string | null; icon: string | null; hue: string | null; counted: string | null; /** Its name as a category: "Golf" for golf courses. */ heading: string | null; used_for: "both" | "lists" | "things"; /** What a search finds it by, with commas. */ words: string | null; logged: string; wishlisted: string;
  repeatable: boolean; shown_under: string | null; themes: string[]; details: Detail[]; /** What its details can say: "Indoor", "Outdoor". */ answers: Record<string, string[]>;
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

/** One answer in the table of doubles: what is in `remove` goes and in `closed` says so; then `into` stays and `from` goes into it, or without `into` they stay apart. */
export type Settled = { into: string | null; from: string[]; pairs: string[]; reports: string[]; remove: string[]; closed: string[]; /** Found by hand, for a report that only had a name. */ other?: string; reply: string };
export type Result = { ok: true; edit: string | null; /** Several at once; undone together. */ edits?: string[]; /** What did not work, while the rest did. */ note?: string } | { ok: false; error: string };

/** A list, or an update to one, that waits to be looked at (list_drafts). */
export type DraftRow = {
  id: string; name: string; /** How many can be searched by name, for a catalogue that has such names. */ names?: number; /** A catalogue. */ yours_first: boolean; kind: "new" | "update"; status: DraftStatus; type: string | null; icon: string | null; hue: string | null;
  questions: number; on: number; open: number; new: number; changed: number; gone: number; /** Only guests of the sport: off the list, or not on it from the start. */ aside: number;
};
export type DraftStatus = "waiting" | "going" | "live" | "leaving" | "removed";
/** What says whether a waiting list can go live together with others. */
export type DraftReady = { themes: string[]; check: DraftCheck | null; credit: Draft["credit"]; source: string; /** Slug of the bigger list. */ part_of: string | null; part_live: boolean; /** That bigger list, while it waits too. */ after: string | null; new_category: boolean };
/** A waiting list or update that was removed from To review. */
export type RemovedDraft = Pick<DraftRow, "id" | "name" | "kind" | "type" | "icon" | "hue"> & { at: string };
export type DraftQuestion = { key: string; label: string } & (
  | { kind: "score"; options: number[]; answer: number; /** For every option, how many things without remarks stay. */ counts: Record<string, number> }
  | { kind: "tag"; on: string; off: string; offShort?: string; answer: "on" | "off"; things: string; such: string; n: number });
export type DraftGroup = { key: string; label: string; on?: string; answer: "on" | "off" | "each" | null; n: number; open: number; examples: string[] };
export type DraftPair = {
  a: string; b: string; answer: "one" | "two" | null; name: string; name_b: string; place: string; km: number | null;
  what_a: string; what_b: string; score_a: number; score_b: number; qid_a: string | null; qid_b: string | null; closed_a: boolean; closed_b: boolean;
};
/** What a new list was checked on. Every part can be missing, for a list from before the rules. */
export type DraftCheck = Partial<{ /** Id of a list of ours. */ part_of: string | null; /** "none", or the catalogue we would have to make. */ bigger: string | null; /** Wikidata id of the city that all of it is about. */ city: string; famous: boolean; picked_by: string | null; picked_url: string | null; changes: string; missing: boolean; /** What happens with what leaves it. */ leaves: "shows" | "counts" | null; said_as: string | null; short_name: string | null }>;
/** One of ours that is part of nothing. */
export type LoneList = { id: string; name: string; type: string; icon: string | null; hue: string | null; things: number; bigger: string | null; /** A catalogue we have of the same kind. */ match: { id: string; name: string } | null };
/** A category that is made when the list goes live. */
export type NewUnder = { name: string; theme: string; icon: string; hue: string };
export type Draft = {
  check: DraftCheck | null; credit: { attribution: string; licence: string | null; url: string | null } | null; could_be_in: { id: string; name: string }[];
  id: string; kind: "new" | "update"; status: DraftStatus; /** When it was removed from To review. */ removed_at?: string | null; name: string; /** How many can be searched by name, for a catalogue that has such names. */ names?: number; /** A catalogue. */ yours_first: boolean; source: string; prepared: string; list: string | null; slug: string | null;
  /** What the number of a thing counts: "Wikipedia pages". */
  score: string | null; /** What is on it: the kind. */ category: string | null; /** The category it comes under, when its things don't say it. */ under?: string | null; /** A category somebody chose here that we don't have yet. */ new_under?: NewUnder | null; new_category: (Partial<CategoryFields> & { key: string }) | null;
  on: number; open: number; /** Live for a month, so undoing it is over. */ fixed: boolean; /** Would go live now. */ todo: number; done: number; countries: number; rest: number;
  /** The year of this version. */ edition: number | null; /** What happens with what leaves the list. */ leaves: string | null;
  changes: { new: number; changed: number; gone: number; aside: number }; /** Of those on a new list: only there when somebody adds them. */ hosts: number; questions: DraftQuestion[]; groups: DraftGroup[]; pairs: DraftPair[];
};
export type DraftThing = {
  id: string; name: string; place: string; what: string; score: number; qid: string | null; closed: boolean; state: "on" | "off" | "open"; answer: "on" | "off" | "closed" | null;
  fields: Record<string, { was: FieldValue; now: FieldValue }>; own: boolean; logs: number | null;
};
export type DraftShow = { total: number; rows: DraftThing[] };
/** A list of ours that waits says with every answer how it stands now. */
export type DraftResult = { ok: true; draft: Draft } | { ok: false; error: string };
export type DraftStep = { ok: true; ready: boolean; done: number; left: number } | { ok: false; error: string };
