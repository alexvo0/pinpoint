import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** A part of a list that counts as a list of its own: a continent, country or city. Code is the flag of a country. */
export type PartRef = { id: string; name: string; code: string | null };
export type Progress = { done: number; total: number };

/** The address of a list, or of one part of it. */
export const listHref = (slug: string, partId?: string | null) => `/l/${slug}${partId ? `?part=${partId}` : ""}`;
/** One line for a list or a part: "McDonald's (Netherlands)". */
export const fullName = (name: string, part: PartRef | null) => (part ? `${name} (${part.name})` : name);
/** List ids repeat once parts are followed, so rows are known by list and part together. */
export const followKey = (listId: string | number, partId?: string | number | null) => (partId ? `${listId}-${partId}` : String(listId));

export const PART_COLS = "part:entities(id,canonical_name,natural_key,entity_types(key))";
export type PartRec = { id: number; canonical_name: string; natural_key: string; entity_types: { key: string } | null };
export function partRef(p: PartRec): PartRef {
  const flag = p.entity_types?.key === "country" || p.entity_types?.key === "territory";
  return { id: String(p.id), name: p.canonical_name, code: flag ? p.natural_key : null };
}

/** The lists somebody follows and the parts they follow, in the order of Home: a part stands right below its list. */
export async function readFollows<L extends { id: number }>(supabase: Db, userId: string, cols: string): Promise<{ list: L; part: PartRef | null }[]> {
  type Row = { position: number; followed_at: string; lists: L | null; part?: PartRec | null };
  const [{ data: whole }, { data: parts }] = await Promise.all([
    supabase.from("list_follows").select(`position,followed_at,lists(${cols})`).eq("user_id", userId),
    supabase.from("list_part_follows").select(`position,followed_at,lists(${cols}),${PART_COLS}`).eq("user_id", userId),
  ]);
  const rows = [...((whole ?? []) as unknown as Row[]), ...((parts ?? []) as unknown as Row[])]
    .flatMap((r) => (r.lists ? [{ list: r.lists, part: r.part ? partRef(r.part) : null, position: r.position, at: r.followed_at }] : []));
  // Rows of one list stay together: they take the place of its first row.
  const first = new Map<number, { position: number; at: string }>();
  const before = (a: { position: number; at: string }, b: { position: number; at: string }) => a.position - b.position || a.at.localeCompare(b.at);
  for (const r of rows) {
    const f = first.get(r.list.id);
    if (!f || before(r, f) < 0) first.set(r.list.id, r);
  }
  return rows.sort((a, b) =>
    before(first.get(a.list.id)!, first.get(b.list.id)!) || a.list.id - b.list.id
    || Number(!!a.part) - Number(!!b.part) || a.at.localeCompare(b.at));
}

/** My counts for whole lists and for parts, by followKey(). */
export async function readProgress(supabase: Db, rows: { listId: number; partId?: string | null }[]): Promise<Map<string, Progress>> {
  const whole = [...new Set(rows.filter((r) => !r.partId).map((r) => r.listId))];
  const parts = rows.filter((r) => r.partId);
  const none = Promise.resolve({ data: [] });
  const [{ data: w }, { data: p }] = await Promise.all([
    whole.length ? supabase.rpc("my_lists_progress_in_parts", { p_list_ids: whole }) : none,
    parts.length
      ? supabase.rpc("my_parts_progress", { p_list_ids: parts.map((r) => r.listId), p_part_ids: parts.map((r) => Number(r.partId)) })
      : none,
  ]);
  return new Map(([...(w ?? []), ...(p ?? [])] as { list_id: number; part_id?: number; done: number; total: number }[])
    .map((r) => [followKey(r.list_id, r.part_id), { done: r.done, total: r.total }]));
}
