import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicClient } from "@/lib/supabase/public";
import type { ListLook } from "@/lib/categories";
import { MARK_COLS, type MakerFacts } from "@/lib/list-mark";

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

export async function shared<T>(cached: () => Promise<T>, direct: () => Promise<T>): Promise<T> {
  try { return await cached(); } catch { return direct(); }
}

type Client = SupabaseClient;
type Org = { name: string; website: string | null };
export type ListFacts = MakerFacts & ListLook & {
  left_at: string | null; taken_down_at: string | null;
  id: number; name: string; slug: string; description: string | null; default_order: string | null; /** Kinds of parts people can follow; null is all. */ follow_parts: string[] | null;
  based_on_note: string | null; based_on_url: string | null; maker: Org | null; based_on: Org | null;
  catalogues: { attribution: string | null; licence: string | null; source_url: string | null; entity_types: { key: string } | null } | null;
};
export type Part = { id: string; name: string; members: number };
export type ListBase = { rec: ListFacts; parts: Part[]; byContinent: boolean; total: number; ranked: boolean; years: boolean; /** What Follow does, see list_follow_mode(). */ followMode: "whole" | "both" | "part"; /** The facts this list has parts for (indoor or outdoor). */ factKeys: string[] };

export type PartRow = { entity_id: number; name: string; members: number; part_type?: string; code?: string | null };
const partsOf = (rows: unknown): Part[] => ((rows ?? []) as PartRow[]).map((p) => ({ id: String(p.entity_id), name: p.name, members: p.members }));

/** A list with its parts and what decides its first order. Null when this reader can't see it. */
export async function readListBase(db: Client, slug: string): Promise<ListBase | null> {
  const { data, error } = await db.from("lists")
    .select(`id,name,slug,icon,hue,left_at,taken_down_at,description,default_order,follow_parts,${MARK_COLS},based_on_note,based_on_url,`
      + "maker:organisations!lists_maker_org_id_fkey(name,website),based_on:organisations!lists_based_on_org_id_fkey(name,website),"
      + "catalogues(attribution,licence,source_url,entity_types(key,category_facts(key)))")
    .eq("slug", slug).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const rec = data as unknown as ListFacts;
  const [parts, first, mode] = await Promise.all([
    db.rpc("list_parts", { p_list_id: rec.id }),
    db.rpc("my_list_page", { p_list_id: rec.id, p_sort: "az", p_limit: 1 }),
    db.rpc("list_follow_mode", { p_list: rec.id }),
  ]);
  const err = parts.error ?? first.error ?? mode.error;
  if (err) throw new Error(err.message);
  const f = first.data as { total: number; ranked: boolean | null; years: boolean | null };
  return {
    rec, parts: partsOf(parts.data), byContinent: ((parts.data ?? []) as PartRow[])[0]?.part_type === "continent",
    total: f.total, ranked: !!f.ranked, years: !!f.years, followMode: mode.data as ListBase["followMode"],
    factKeys: (data as unknown as { catalogues: { entity_types: { category_facts: { key: string }[] | null } | null } | null }).catalogues?.entity_types?.category_facts?.map((f) => f.key) ?? [],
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

export type PartRows = { trail: PartRow[]; continent: PartRow | null; country: PartRow | null; countries: PartRow[]; cities: PartRow[] };
/** A part with the places it sits in, and the countries and cities next to it that have a chip of their own. */
export async function readPartRows(db: Client, listId: number, part: string, byContinent: boolean): Promise<PartRows> {
  const { data, error } = await db.rpc("list_part_trail", { p_list_id: listId, p_part_id: Number(part) });
  if (error) throw new Error(error.message);
  const trail = (data ?? []) as PartRow[];
  const up = (...types: string[]) => trail.find((p) => types.includes(p.part_type ?? "")) ?? null;
  const continent = byContinent ? up("continent") : null, country = up("country", "territory");
  const none = Promise.resolve({ data: [], error: null });
  const [countries, cities] = await Promise.all([
    continent ? db.rpc("list_country_parts", { p_list_id: listId, p_continent: continent.entity_id }) : none,
    country ? db.rpc("list_city_parts", { p_list_id: listId, p_country: country.entity_id }) : none,
  ]);
  const err = countries.error ?? cities.error;
  if (err) throw new Error(err.message);
  return { trail, continent, country, countries: (countries.data ?? []) as PartRow[], cities: (cities.data ?? []) as PartRow[] };
}
export async function sharedPartRows(listId: number, part: string, byContinent: boolean) {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readPartRows(publicClient(), listId, part, byContinent);
}

/** One page of a list, or the points of its map, as somebody without an account sees them. Not for searches. */
export async function sharedRpc(fn: "my_list_page" | "my_long_list_page" | "my_list_points" | "list_facts", args: Record<string, string | number | null>): Promise<unknown> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export const EXPLORE_COLS = `id,name,slug,icon,hue,is_official,created_at,city_id,${MARK_COLS},catalogues(entity_types(key,under:shown_under_id(key)))` as const;
export type ExploreRec = MakerFacts & ListLook & {
  id: number; name: string; slug: string; is_official: boolean; created_at: string; /** The city the whole list is about. */ city_id: number | null; catalogues: { entity_types: { key: string; /** The category it shows under (McDonald's under Restaurants). */ under: { key: string } | null } | null } | null;
};
export type ExploreBase = {
  themes: { id: number; key: string; name: string }[];
  /** Theme ids per list id. */
  under: Record<string, number[]>;
  lists: { rec: ExploreRec; total: number; followers: number }[];
};
/** Explore without anything personal: themes, lists, how many things they have and how many people follow them. */
export async function readExplore(db: Client): Promise<ExploreBase> {
  const [themes, browse, recs] = await Promise.all([
    db.from("themes").select("id,key,name,position").order("position"),
    db.from("list_browse_themes").select("theme_id,list_id"),
    // Pinpoint's own first, then the newest of what people made for everyone.
    db.from("lists").select(EXPLORE_COLS).or("is_official.eq.true,and(owner_id.not.is.null,visibility.eq.public,review_state.neq.declined)")
      .is("derived_from_entity_id", null).order("is_official", { ascending: false }).order("created_at", { ascending: false }).limit(1000),
  ]);
  const err = themes.error ?? browse.error ?? recs.error;
  if (err) throw new Error(err.message);
  const lists = (recs.data ?? []) as unknown as ExploreRec[];
  const ids = lists.map((l) => l.id);
  const [sizes, follows] = await Promise.all([
    db.from("list_sizes").select("list_id,members").in("list_id", ids),
    db.rpc("list_follower_counts", { p_list_ids: ids }),
  ]);
  const err2 = sizes.error ?? follows.error;
  if (err2) throw new Error(err2.message);
  const total = new Map((sizes.data ?? []).map((r) => [r.list_id as number, r.members as number]));
  const followers = new Map(((follows.data ?? []) as { list_id: number; followers: number }[]).map((r) => [r.list_id, Number(r.followers)]));
  const under: Record<string, number[]> = {};
  for (const r of (browse.data ?? []) as { theme_id: number; list_id: number }[]) (under[r.list_id] ??= []).push(r.theme_id);
  return {
    themes: (themes.data ?? []) as ExploreBase["themes"], under,
    lists: lists.map((rec) => ({ rec, total: total.get(rec.id) ?? 0, followers: followers.get(rec.id) ?? 0 })),
  };
}
export async function sharedExplore(): Promise<ExploreBase> {
  "use cache: remote";
  cacheTag(CATALOGUE, EXPLORE);
  cacheLife(LIFE);
  return readExplore(publicClient());
}

export type FieldSwitch = { field_key: string; placement: string; position: number; label_override: string | null; options_override: unknown[] | null };
export type FieldBase = { type: FieldSwitch[]; defs: { key: string; label: string; input_type: string; options: unknown[] | null }[] };
/** The log fields of one category, with the register of all fields. */
export async function readFields(db: Client, typeId: number): Promise<FieldBase> {
  const [type, defs] = await Promise.all([
    db.from("entity_type_log_fields").select("field_key,placement,position,label_override,options_override").eq("entity_type_id", typeId),
    db.from("log_field_defs").select("key,label,input_type,options"),
  ]);
  const err = type.error ?? defs.error;
  if (err) throw new Error(err.message);
  return { type: (type.data ?? []) as FieldSwitch[], defs: (defs.data ?? []) as FieldBase["defs"] };
}
export async function sharedFields(typeId: number) {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  return readFields(publicClient(), typeId);
}
