import type { PartRef } from "@/lib/list-parts";
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { SetAnswers } from "@/lib/answers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicClient } from "@/lib/supabase/public";
import type { AddedChoice } from "@/lib/choices";
import type { ListLook } from "@/lib/categories";
import { MARK_COLS, type MakerFacts } from "@/lib/list-mark";
import { NOTHING_SAID, type SaidRows } from "@/lib/said";
import type { SearchRules } from "@/lib/search-order";

/**
 * What is the same for everybody (lists, their parts, the map somebody without ticks sees), kept in the cache that all
 * servers share. Never put anything of one person in here: these functions read as somebody who is not signed in.
 * Everything carries the tag "catalogue"; the back-end clears it after an edit (`updateTag`), an import shows after
 * ten minutes. A failed read throws, so it is never kept; `shared()` then reads it the ordinary way.
 */
export const CATALOGUE = "catalogue";
/** Only Explore. Cleared when somebody changes a list of their own, so a list made private is gone at once. */
export const EXPLORE = "explore";
const LIFE = { stale: 60, revalidate: 600, expire: 86400 };

/** Longer than this and it was the database's time limit. */
const TOO_LONG = 2500;
export async function shared<T>(cached: () => Promise<T>, direct: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try { return await cached(); } catch (e) {
    // Asking a database that is too busy the same thing again only makes it busier.
    if (performance.now() - start > TOO_LONG) throw e;
    return direct();
  }
}

type Client = SupabaseClient;
type Org = { name: string; website: string | null };
export type ListFacts = MakerFacts & ListLook & {
  tick_word: string | null; left_at: string | null; taken_down_at: string | null; /** Its maker made it one to do together. */ together_at: string | null;
  id: number; name: string; slug: string; /** After the username of its maker. */ address: string | null; /** The city the whole list is about. */ city_id: number | null; description: string | null; default_order: string | null; show_total: boolean | null; /** Its maker chose large photos. */ guide: boolean; /** Since when it misses something it needs for that. */ short_since: string | null; /** The photo on top of it. */ cover_id: number | null; /** Its maker is paid for it. */ paid: boolean; /** Private, but friends of its maker see it. */ for_friends: boolean; /** Off: its ranks are only an order. */ numbers: boolean; /** Kinds of parts people can follow; null is all. */ follow_parts: string[] | null; /** A place that is missing can be added. */ takes_missing: boolean; /** What happens with what leaves it, see leave_list(). */ left_rule: "shows" | "counts" | null; /** "Had a star". */ left_as: string | null; /** The year of the version that is live. */ edition: number | null;
  based_on_note: string | null; based_on_url: string | null; maker: Org | null; based_on: Org | null; /** The bigger list of ours it stands in: Books, for Booker. */ part_of: { name: string; slug: string } | null; /** Its own category, when its things don't say it. */ own: { key: string } | null; /** What a log asks because of this list. */ list_log_fields: { field_key: string }[];
  catalogues: { attribution: string | null; licence: string | null; source_url: string | null; entity_types: { key: string; /** What sort of thing it is, see byItsName(). */ primitive: string; /** What somebody can track, see src/lib/ways.ts. */ ways: string[] | null } | null } | null;
};
export type Part = { id: string; name: string; members: number };
export type ListBase = { rec: ListFacts; parts: Part[]; byContinent: boolean; total: number; ranked: boolean; years: boolean; /** Most things on it have a spot on the map. */ placed: boolean; /** What Follow does, see list_follow_mode(). */ followMode: "whole" | "both" | "part"; /** The facts this list has parts for (indoor or outdoor). */ factKeys: string[] };

export type PartRow = { entity_id: number; name: string; members: number; part_type?: string; code?: string | null };
const partsOf = (rows: unknown): Part[] => ((rows ?? []) as PartRow[]).map((p) => ({ id: String(p.entity_id), name: p.name, members: p.members }));

/** A list with its parts and what decides its first order. Null when this reader can't see it. */
export async function readListBase(db: Client, slug: string): Promise<ListBase | null> {
  // Both by the name in the address, so neither waits for the other.
  const [{ data, error }, start] = await Promise.all([db.from("lists")
    .select(`id,name,slug,address,icon,hue,tick_word,left_at,taken_down_at,together_at,city_id,description,default_order,show_total,guide,short_since,paid,cover_id,for_friends,numbers,follow_parts,takes_missing,left_rule,left_as,edition,${MARK_COLS},based_on_note,based_on_url,`
      + "maker:organisations!lists_maker_org_id_fkey(name,website),based_on:organisations!lists_based_on_org_id_fkey(name,website),"
      + "part_of:part_of_id(name,slug),own:entity_types!lists_category_id_fkey(key),list_log_fields(field_key),catalogues(attribution,licence,source_url,entity_types(key,primitive,ways,category_facts(key,category)))")
    .eq("slug", slug).maybeSingle(), db.rpc("list_start", { p_slug: slug })]);
  const err = error ?? start.error;
  if (err) throw new Error(err.message);
  if (!data || !start.data) return null;
  const rec = data as unknown as ListFacts;
  const { parts, basics: f, mode } = start.data as { parts: PartRow[]; basics: Basics; mode: ListBase["followMode"] };
  return {
    rec, parts: partsOf(parts), byContinent: parts[0]?.part_type === "continent",
    total: f.total, ranked: !!f.ranked, years: !!f.years, placed: !!f.placed, followMode: mode,
    factKeys: (data as unknown as { catalogues: { entity_types: { category_facts: { key: string; category: string | null }[] | null } | null } | null }).catalogues?.entity_types?.category_facts
      // The music of a club says nothing about a concert hall.
      ?.filter((f) => !f.category || f.category === (data as unknown as { own: { key: string } | null }).own?.key).map((f) => f.key) ?? [],
  };
}

/** Only lists of Pinpoint and organisations: somebody's own list must show their edit at once. Null for the others. */
export async function sharedListBase(slug: string): Promise<ListBase | null> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const base = await readListBase(publicClient(), slug);
  return base?.rec.owner_id ? null : base;
}

export type Basics = { total: number; ranked: boolean | null; years: boolean | null; placed?: boolean; /** Our list of a sport: any other venue can be added too (`my_hosts_to_add()`). */ hosts?: boolean };
/** How long a list is and how it is ordered, for a very long one: working that out takes longer than a search in it. Null for the others, which are quick and may be somebody's own. */
export async function sharedLongBasics(listId: number, over: number): Promise<Basics | null> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc("list_basics", { p_list: listId });
  if (error) throw new Error(error.message);
  const b = data as Basics | null;
  return b && b.total > over ? b : null;
}

/** One part of a list, or null when the list has no such part. */
export async function readPart(db: Client, listId: number, part: string): Promise<PartRow | null> {
  const { data, error } = await db.rpc("list_part_trail", { p_list_id: listId, p_part_id: Number(part) });
  if (error) throw new Error(error.message);
  return ((data ?? []) as PartRow[]).find((p) => String(p.entity_id) === part) ?? null;
}
export async function sharedPart(listId: number, part: string) {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readPart(publicClient(), listId, part);
}

export type SharedFn = "my_list_page" | "my_long_list_page" | "my_list_points" | "list_facts" | "my_part_pills" | "list_same_place" | "list_map_view" | "list_new_ones";
/** One page of a list, or the points of its map, as somebody without an account sees them. Not for searches. */
export async function sharedRpc(fn: SharedFn, args: Record<string, string | number | null>): Promise<unknown> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

/** What to tick straight away on a long list, see start_things(). `kind`: what sort of place it is, or "around" for what is closest to the city. */
type StartRow = { id: string; type: string; name: string; street?: string | null; place?: string | null; country: string | null; year: number | null };
type StartPlace = { name: string | null; kind: string; rows: StartRow[] };
export type FirstTicks = { near: StartPlace | null; wider: StartPlace | null; known: StartRow[] };
export async function readFirstTicks(db: Client, listId: number, city: string | null): Promise<FirstTicks | null> {
  const { data, error } = await db.rpc("start_things", { p_list: listId, p_city: city === null ? null : Number(city) });
  if (error) throw new Error(error.message);
  return data as FirstTicks | null;
}
export async function sharedFirstTicks(listId: number, city: string | null) {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readFirstTicks(publicClient(), listId, city);
}

export const EXPLORE_COLS = `id,name,slug,icon,hue,tick_word,is_official,city_id,show_total,${MARK_COLS},catalogues(entity_types(key,under:shown_under_id(key)))` as const;
export type ExploreRec = MakerFacts & ListLook & {
  id: number; name: string; slug: string; tick_word: string | null; is_official: boolean; show_total: boolean | null; /** The city the whole list is about. */ city_id: number | null; catalogues: { entity_types: { key: string; /** The category it shows under (McDonald's under Restaurants). */ under: { key: string } | null } | null } | null;
};
export type ExploreBase = {
  themes: { id: number; key: string; name: string }[];
  /** Per theme the order of its lists in the first minutes, set in the back-end. */
  start: Record<number, string[]>;
  /** Theme ids per list id. */
  under: Record<string, number[]>;
  lists: { rec: ExploreRec; total: number; followers: number; /** Words it is found by, besides its name. */ words: string | null; /** Its place under Popular, set in the back-end. */ featured: number | null; /** Only a badge: not in Explore. */ quiet?: boolean; /** The bigger list it stands in, by id. */ partOf: string | null; /** Known by its own name, so it always shows. */ famous: boolean; /** What is on it says so ("WorldTour"): a series. */ said?: boolean; /** Its name on the page of the bigger list ("Monuments"). */ short?: string | null; /** Nothing on it has a spot on the map. */ flat: boolean; /** Opens on what somebody logged. */ catalogue: boolean; /** Which kinds of parts can be followed: all, some, or none. */ parts: "all" | string[] | null }[];
  /** Parts of lists by type ("Ferrari cars"), the largest first. can: they may be followed. also: what else people call it. */
  types: { listId: string; id: string; name: string; own: string; fact: string; members: number; can: boolean; also?: string | null }[];
  /** The parts most people follow by themselves, of any kind. */
  followed: (PartRef & { listId: string; members: number; followers: number })[];
  /** What the back-end says about one search. */
  searches: SearchRules;
  /** The same per category (entity_types.key). */
  words: Record<string, string>;
};
/** By kind, how many films, books, artists and so on can be found by name (name_counts). */
export type NameCounts = Record<string, number>;
/** Never a reason for a page to fail. */
export async function readNameCounts(db: Client): Promise<NameCounts> {
  const { data } = await db.from("name_counts").select("kind,names");
  return Object.fromEntries((data ?? []).map((r) => [r.kind as string, r.names as number]));
}
export async function sharedNameCounts(): Promise<NameCounts> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readNameCounts(publicClient());
}

/** What the details of things can say (detail_answers): "Indoor", "Outdoor" or "Both". */
export async function sharedAnswers(): Promise<SetAnswers> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc("set_answers");
  if (error) throw new Error(error.message);
  return data as SetAnswers;
}

/** Titles or artists of ours that have these words, for who has no account yet. Those we only know by name come from namesNotOurs(). */
export type NameHit = { id: string; name: string; type: string; about: string | null };
export async function sharedNames(q: string, artists: boolean): Promise<NameHit[]> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife({ stale: 300, revalidate: 86_400, expire: 86_400 * 7 });
  const db = publicClient(), kinds = artists ? ["artist"] : ["film", "series", "book", "video_game"];
  const ours = await db.rpc("search_things", { p_q: q, p_limit: 40 });
  if (ours.error) throw new Error(ours.error.message);
  const mine = (ours.data as { id: string; name: string; type: string }[]).filter((t) => kinds.includes(t.type)).slice(0, 12);
  const { data: more } = mine.length ? await db.from("entities").select("id,attributes").in("id", mine.map((t) => Number(t.id))) : { data: [] };
  const line = new Map(((more ?? []) as { id: number; attributes: Record<string, unknown> | null }[]).map(({ id, attributes: a }) => [String(id), [a?.director ?? a?.author ?? a?.creator ?? a?.make, a?.year].filter((x) => typeof x === "string" || typeof x === "number").join(", ") || null]));
  return mine.map((t) => ({ id: t.id, name: t.name, type: t.type, about: line.get(t.id) ?? null }));
}

/** A list as explore_lists() gives it: what is ordinary (public, nothing filled in, no followers) is left out, so thousands of them fit in the cache. */
type ExploreRow = {
  id: number; name: string; slug: string; icon?: string; hue?: string; official?: true; city?: number; visibility?: string; owner?: string; org?: number;
  show_total?: boolean; review?: string; approved?: string; type?: string; under?: string; themes?: number[]; total?: number; followers?: number; word?: string; words?: string; featured?: number; part_of?: number; famous?: true; said?: string; short?: string; quiet?: true; flat?: true; yours_first?: true; /** Everything there is, chosen by nobody. */ facts?: true; parts?: "all" | string[];
};
type ExploreRows = { themes: (ExploreBase["themes"][number] & { start?: number[] })[]; lists: ExploreRow[]; words: Record<string, string> | null; types: [number, number, string, string, string, number, boolean, (string | null)?][] | null;
  followed: [number, number, string, string | null, string | null, string | null, number, number][] | null; searches?: Record<string, { first?: number; not?: number[] }> | null };
async function readRows(db: Client): Promise<ExploreRows> {
  const { data, error } = await db.rpc("explore_lists");
  if (error) throw new Error(error.message);
  return data as ExploreRows;
}
function unpack({ themes, lists, words, types, followed, searches }: ExploreRows): ExploreBase {
  return {
    themes: themes.map(({ id, key, name }) => ({ id, key, name })), start: Object.fromEntries(themes.map((t) => [t.id, (t.start ?? []).map(String)])), words: words ?? {},
    searches: Object.fromEntries(Object.entries(searches ?? {}).map(([k, r]) => [k, { ...(r.first && { first: String(r.first) }), ...(r.not && { not: r.not.map(String) }) }])),
    types: (types ?? []).map(([list, id, name, own, fact, members, can, also]) => ({ listId: String(list), id: String(id), name, own, fact, members, can, also: also ?? null })),
    followed: (followed ?? []).map(([list, id, name, code, fact, own, members, followers]) => ({ listId: String(list), id: String(id), name, code, fact, own, members, followers })),
    under: Object.fromEntries(lists.flatMap((l) => (l.themes ? [[l.id, l.themes]] : []))),
    lists: lists.map((l) => ({
      rec: {
        id: l.id, name: l.name, slug: l.slug, icon: l.icon ?? null, hue: l.hue ?? null, tick_word: l.word ?? null, is_official: !!l.official, city_id: l.city ?? null, show_total: l.show_total ?? null,
        visibility: l.visibility ?? "public", owner_id: l.owner ?? null, maker_org_id: l.org ?? null,
        review_state: l.review ?? "none", org_approved_at: l.approved ?? null, yours_first: !!l.yours_first, picked: !l.facts,
        catalogues: l.type ? { entity_types: { key: l.type, under: l.under ? { key: l.under } : null } } : null,
      },
      total: l.total ?? 0, followers: l.followers ?? 0, words: l.words ?? null, featured: l.featured ?? null, partOf: l.part_of ? String(l.part_of) : null, famous: !!l.famous, said: !!l.said, short: l.short ?? null, quiet: !!l.quiet, flat: !!l.flat, catalogue: !!l.yours_first, parts: l.parts ?? null,
    })),
  };
}
export const NO_LISTS: ExploreBase = { themes: [], start: {}, under: {}, lists: [], words: {}, types: [], followed: [], searches: {} };
/** Explore without anything personal: themes, lists, how many things they have and how many people follow them. */
export const readExplore = async (db: Client): Promise<ExploreBase> => unpack(await readRows(db));
async function sharedRows(): Promise<ExploreRows> {
  "use cache: remote";
  cacheTag(CATALOGUE, EXPLORE);
  cacheLife(LIFE);
  return readRows(publicClient());
}
export const sharedExplore = async (): Promise<ExploreBase> => unpack(await sharedRows());

/** Which races say "Monument" or "WorldTour". Never a reason for a page to fail. */
export async function readSaid(db: Client): Promise<SaidRows> {
  const { data } = await db.rpc("said_on_things");
  return (data as SaidRows | null) ?? NOTHING_SAID;
}
export async function sharedSaid(): Promise<SaidRows> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc("said_on_things");
  if (error) throw new Error(error.message);
  return data as SaidRows;
}

export type FieldSwitch = { field_key: string; placement: string; position: number; label_override: string | null; options_override: unknown[] | null };
export type FieldBase = { type: FieldSwitch[]; defs: { key: string; label: string; input_type: string; options: unknown[] | null; own_answer: boolean; shared_choices: boolean; choices_from: string | null; /** We look at what people type themselves. */ checked?: boolean }[]; /** Answers for the whole category. */ added?: AddedChoice[] };
/** The log fields of one category, with the register of all fields. */
export async function readFields(db: Client, typeId: number): Promise<FieldBase> {
  const [type, defs, added] = await Promise.all([
    db.from("entity_type_log_fields").select("field_key,placement,position,label_override,options_override,entity_types(key)").eq("entity_type_id", typeId),
    db.from("log_field_defs").select("key,label,input_type,options,own_answer,shared_choices,choices_from,unchecked"),
    db.rpc("choices_everywhere", { p_type: typeId }),
  ]);
  const err = type.error ?? defs.error;
  if (err) throw new Error(err.message);
  const rows = (type.data ?? []) as unknown as (FieldSwitch & { entity_types: { key: string } | null })[], kind = rows[0]?.entity_types?.key ?? "";
  return { type: rows, added: (added.data ?? []) as AddedChoice[],
    defs: ((defs.data ?? []) as (FieldBase["defs"][number] & { unchecked: string[] | null })[]).map(({ unchecked, ...d }) => ({ ...d, checked: !unchecked?.includes(kind) })) };
}
/** The largest types of each of our lists that has them, by list id: for the first minutes. */
export async function readTypes(db: Client): Promise<Record<string, { id: string; name: string }[]>> {
  const { data, error } = await db.rpc("types_to_pick");
  if (error) throw new Error(error.message);
  return data as Record<string, { id: string; name: string }[]>;
}
export async function sharedTypes() {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readTypes(publicClient());
}
export async function sharedFields(typeId: number) {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readFields(publicClient(), typeId);
}
