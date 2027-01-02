import "server-only";
import type { ListLook } from "@/lib/categories";
import { cache } from "react";
import { readChoices, uniqueChoices, type AddedChoice, type Choice } from "@/lib/choices";
import { createClient } from "@/lib/supabase/server";
import { readNameCounts } from "@/lib/shared";
import { branchName } from "@/lib/data";
import type { Health, Pace } from "@/lib/health-text";
import { doubleCases, type DoublesQueue } from "@/lib/doubles";
import type { AdminCategory, AdminEntity, AdminList, AdminListRow, Double, Draft, DraftReady, DraftRow, DraftShow, Edit, LoneList, MissingPlace, NameList, NewName, Option, Queue, Ref, RemovedDraft, TypedAnswer } from "@/lib/admin-types";

/**
 * Whether the signed-in person may use the back-end. This only decides what to draw: every admin_*
 * database function checks it again, so a missed check here opens nothing.
 */
export const isAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return false;
  const { data } = await supabase.rpc("is_admin");
  return data === true;
});

async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** fixed: from the source or for the whole category, so not to take off here. */
export type ThingChoices = { field: string; label: string; shared: boolean; /** The same everywhere, such as seat areas. */ wide: boolean; fixed: Choice[]; added: AddedChoice[] };

export const PAGE = 100;
const getNames = cache(async () => readNameCounts(await createClient()));
/** How many can be searched by name, beside a catalogue: its own things are only the start. */
async function withNames<T extends { yours_first: boolean; names?: number }>(rows: T[], kind: (r: T) => string | null): Promise<T[]> {
  if (!rows.some((r) => r.yours_first)) return rows;
  const names = await getNames();
  return rows.map((r) => (r.yours_first ? { ...r, names: names[kind(r) ?? ""] } : r));
}
type RawMissing = Omit<MissingPlace, "near"> & { address: string | null; near: (MissingPlace["near"][number] & { type: string; address: string | null })[] };
export const getNewNames = () => read<NewName[]>("admin_new_names");
export const getQueue = cache(async (): Promise<Queue> => {
  const [queue, answers, doubles, missing, names] = await Promise.all([
    read<Omit<Queue, "answers" | "doubles" | "missing" | "names" | "nameLists">>("admin_queue"), read<TypedAnswer[]>("admin_answers"), read<DoublesQueue>("admin_doubles_queue"),
    read<RawMissing[]>("admin_missing"), getNewNames(),
  ]);
  return { ...queue, answers, names, nameLists: names.length ? await read<NameList[]>("admin_name_lists") : [], doubles: doubleCases(doubles),
    missing: missing.map((m) => ({ ...m, name: branchName(m.type, m.name, m.address), near: m.near.map((n) => ({ ...n, name: branchName(n.type, n.name, n.address) })) })) };
});
/** Every list at once: a few hundred short rows, so filtering them asks nothing more. */
export const getLists = async () => withNames(await read<AdminListRow[]>("admin_all_lists"), (l) => l.type);
/** Per list how many of its places have no spot. Slow, so it comes after the page. */
export const getNoPlace = () => read<Record<string, number>>("admin_no_place");
export async function getAdminList(id: string, q: string | null, filter: string, page: number) {
  const list = await read<AdminList | null>("admin_list", { p_id: Number(id), p_q: q, p_filter: filter, p_limit: PAGE, p_offset: page * PAGE });
  return list && (await withNames([list], (l) => l.type))[0];
}
export const getDoubles = (id: string) => read<Double[]>("admin_doubles", { p_list: Number(id) });
export const getAdminEntity = (id: string) => read<AdminEntity | null>("admin_entity", { p_id: Number(id) });
export const findThings = (q: string, type: string | null = null) => read<Ref[]>("admin_find", { p_q: q, p_type: type });
export const getHistory = (before: string | null, about: string | null = null, q: string | null = null, limit = 50) =>
  read<Edit[]>("admin_history", { p_before: before ? Number(before) : null, p_about: about, p_q: q, p_limit: limit });

export const getDraftReady = () => read<Record<string, DraftReady>>("admin_draft_ready");

export const getHealth = () => read<Health>("admin_health");
export const getPace = () => read<Pace[]>("admin_pace");
/** How many parts of Health need a look, for the menu. A failure here never keeps the rest of the back-end away. */
export const getHealthOff = () => read<number>("admin_health_off").catch(() => 0);
export const getLacking = (type: string, detail: string, page: number) =>
  read<{ total: number; rows: Ref[] } | null>("admin_lacking", { p_type: type, p_detail: detail, p_limit: PAGE, p_offset: page * PAGE });
/** Lists of ours that are part of nothing. */
export const getLone = () => read<LoneList[]>("admin_no_catalogue");
/** Lists of ours for Popular in Explore, the chosen ones first and in order. */
export const getPopular = async () => (await read<{ id: string; name: string; type: string | null; icon: string | null; hue: string | null; on: boolean; themes: string[] }[]>("admin_popular"))
  .map(({ type, icon, hue, themes, ...l }) => ({ ...l, /** The small line below the name. */ parts: themes.map((name) => ({ name })), categoryKey: type, look: { icon, hue } }));
export type StartRow = { id: string; name: string; categoryKey: string | null; category: string | null; look: ListLook; followers: number; /** It has a place in the order. */ placed: boolean };
/** Per theme the lists somebody can pick from in the first minutes, in their order. */
export const getStartLists = async () => (await read<{ id: number; key: string; name: string; lists: (Omit<StartRow, "look" | "categoryKey"> & { type: string | null; icon: string | null; hue: string | null })[] }[]>("admin_start_lists"))
  .map((t) => ({ ...t, lists: t.lists.map(({ type, icon, hue, ...l }): StartRow => ({ ...l, categoryKey: type, look: { icon, hue } })) }));
/** What is chosen per search: a list that goes first, lists that stay away, and the one we watch for. */
export const getSearches = () => read<{ words: string; rows: { id: string; name: string; says: "first" | "not" | "watch" }[] }[]>("admin_searches");
/** Words at least two people searched for and found nothing. */
export const getMissed = () => read<{ words: string; people: number; at: string }[]>("admin_missed");

/** How much waits for an answer: the number beside "To review". */
export const waitingIn = (q: Queue, drafts: DraftRow[]) =>
  q.counts.reduce((n, c) => n + c.n, q.lists.length + q.things.length + q.answers.length + q.doubles.length + q.missing.length + q.names.length + drafts.length);
export const getDrafts = cache(async () => withNames(await read<DraftRow[]>("admin_drafts"), (d) => d.type));
export const getRemovedDrafts = () => read<RemovedDraft[]>("admin_removed_drafts");
export async function getDraft(id: string) {
  const draft = await read<Draft | null>("admin_draft", { p_id: Number(id) });
  return draft && (await withNames([draft], (d) => d.category))[0];
}
export const getDraftThings = (id: string, show: string, limit = 20) => read<DraftShow>("admin_draft_things", { p_id: Number(id), p_show: show, p_limit: limit });
export const getDraftPoints = (id: string) => read<[lat: number, lng: number, n: number][]>("admin_draft_points", { p_id: Number(id) });

/** Kinds of things: what a new thing is, and what is on a list. */
export async function getCategories(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entity_types").select("key,name").is("merged_into_id", null).neq("used_for", "lists").order("name");
  return (data ?? []) as Option[];
}
export const getAdminCategories = () => read<AdminCategory[]>("admin_categories");
export const getListThemes = (id: string) => read<string[] | null>("admin_list_themes", { p_id: Number(id) });
export async function getThemes(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("themes").select("key,name").order("position");
  return (data ?? []) as Option[];
}
/** What happens at a venue; nothing for any other thing. */
export async function getVenueUses(id: string): Promise<string[]> {
  const { data } = await (await createClient()).rpc("venue_uses", { p_ids: [Number(id)] });
  return ((data ?? []) as { uses: string[] }[])[0]?.uses ?? [];
}
/** The details of a log that people can answer in their own words, with what the back-end added for one thing. */
export async function getThingChoices(id: string, type: string): Promise<ThingChoices[]> {
  const supabase = await createClient();
  const [{ data: on }, { data: defs }, { data: added }, { data: thing }] = await Promise.all([
    supabase.from("entity_type_log_fields").select("field_key,label_override,options_override,entity_types!inner(key)").eq("entity_types.key", type).order("position"),
    supabase.from("log_field_defs").select("key,label,options,choices_from,shared_choices,together").eq("own_answer", true),
    supabase.rpc("log_choices_of", { p_entity: Number(id) }),
    supabase.from("entities").select("attributes").eq("id", Number(id)).maybeSingle(),
  ]);
  return ((on ?? []) as { field_key: string; label_override: string | null; options_override: unknown[] | null }[]).flatMap((f) => {
    const d = (defs ?? []).find((x) => x.key === f.field_key);
    if (!d) return [];
    const attributes = (thing?.attributes ?? {}) as Record<string, unknown>;
    return [{ field: d.key as string, label: f.label_override ?? (d.label as string), shared: d.shared_choices as boolean, wide: ((d.together ?? []) as string[]).includes(type),
      fixed: uniqueChoices([...readChoices(d.choices_from ? attributes[d.choices_from as string] : null), ...readChoices(f.options_override ?? d.options)]),
      added: ((added ?? []) as AddedChoice[]).filter((c) => c.field === d.key && !c.typed) }];
  });
}
/** Every log detail there is. A new one goes into the register first, never through the back-end. */
export async function getLogDetails(): Promise<{ key: string; label: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("log_field_defs").select("key,label").order("label");
  return (data ?? []) as { key: string; label: string }[];
}
export async function getCountries(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entities").select("natural_key,canonical_name").eq("source", "iso3166").not("natural_key", "like", "%-%").order("canonical_name").limit(400);
  return ((data ?? []) as { natural_key: string; canonical_name: string }[]).map((c) => ({ key: c.natural_key, name: c.canonical_name }));
}
export async function getOrganisations(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("organisations").select("id,name").order("name").limit(1000);
  return ((data ?? []) as { id: number; name: string }[]).map((o) => ({ id: String(o.id), name: o.name }));
}
