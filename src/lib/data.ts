import "server-only";
import { createClient } from "@/lib/supabase/server";

// bigint ids go to the client as strings.
const s = (v: unknown) => (v == null ? "" : String(v));

export type ListSummary = {
  id: string; name: string; slug: string; categoryKey: string | null;
  done: number; total: number; followed: boolean;
};
export type ListRow = {
  entityId: string; name: string; slug: string; rank: number | null; ordinal: number | null;
  categoryKey: string; done: boolean; logged: boolean; wished: boolean;
};

type ListRec = { id: number; name: string; slug: string; catalogues: { entity_types: { key: string } | null } | null };
const LIST_COLS = "id,name,slug,catalogues(entity_types(key))";

export async function getUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
}

async function progressFor(ids: number[]) {
  if (!ids.length) return new Map<string, { done: number; total: number }>();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_lists_progress", { p_list_ids: ids });
  return new Map(((data ?? []) as { list_id: number; done: number; total: number }[])
    .map((r) => [s(r.list_id), { done: r.done, total: r.total }]));
}

function summarise(recs: ListRec[], prog: Map<string, { done: number; total: number }>, followed: Set<string>): ListSummary[] {
  return recs.map((l) => ({
    id: s(l.id), name: l.name, slug: l.slug,
    categoryKey: l.catalogues?.entity_types?.key ?? null,
    done: prog.get(s(l.id))?.done ?? 0, total: prog.get(s(l.id))?.total ?? 0,
    followed: followed.has(s(l.id)),
  }));
}

export async function getFollowedLists(): Promise<ListSummary[]> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("list_follows")
    .select(`position, lists(${LIST_COLS})`)
    .eq("user_id", user.id)
    .order("position").order("followed_at");
  const recs = ((data ?? []) as unknown as { lists: ListRec | null }[]).flatMap((r) => (r.lists ? [r.lists] : []));
  const prog = await progressFor(recs.map((r) => r.id));
  return summarise(recs, prog, new Set(recs.map((r) => s(r.id))));
}

export async function getList(slug: string) {
  const supabase = await createClient();
  const { data: rec } = await supabase.from("lists").select(`${LIST_COLS},description`).eq("slug", slug).maybeSingle();
  if (!rec) return null;
  const l = rec as unknown as ListRec & { description: string | null };
  const user = await getUser();
  const [{ data: rows }, followedRes] = await Promise.all([
    supabase.rpc("my_list_rows", { p_list_id: l.id }),
    user
      ? supabase.from("list_follows").select("list_id").eq("user_id", user.id).eq("list_id", l.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const list: ListRow[] = ((rows ?? []) as Record<string, unknown>[]).map((r) => ({
    entityId: s(r.entity_id), name: r.name as string, slug: r.slug as string,
    rank: (r.rank as number | null) ?? null, ordinal: (r.ordinal as number | null) ?? null,
    categoryKey: r.entity_type_key as string, done: !!r.done, logged: !!r.logged, wished: !!r.wished,
  }));
  const ranked = list.some((r) => r.rank != null);
  list.sort((a, b) => (ranked ? (a.rank ?? 1e9) - (b.rank ?? 1e9) : a.name.localeCompare(b.name)));
  return {
    id: s(l.id), name: l.name, slug: l.slug, description: l.description,
    categoryKey: l.catalogues?.entity_types?.key ?? null,
    followed: !!followedRes.data, signedIn: !!user, ranked, rows: list,
    done: list.filter((r) => r.done).length, total: list.length,
  };
}

export type FieldDef = {
  key: string; label: string; input: string; placement: "first" | "button";
  options: unknown[]; position: number;
};

export async function getEntity(id: string) {
  const supabase = await createClient();
  const { data: e } = await supabase
    .from("entities")
    .select("id,canonical_name,slug,summary,attributes,entity_type_id,entity_types(key,name,repeatable,status_labels)")
    .eq("id", id).maybeSingle();
  if (!e) return null;
  const type = (e as unknown as { entity_types: { key: string; name: string; repeatable: boolean; status_labels: Record<string, string> } }).entity_types;
  const user = await getUser();

  // Lists this thing counts for: lists whose members contain it (closure), followed ones first.
  const { data: anc } = await supabase.from("containment_closure").select("ancestor_id").eq("descendant_id", e.id);
  const ancIds = [...new Set((anc ?? []).map((a) => a.ancestor_id as number).concat([e.id as number]))];
  const { data: mem } = await supabase.from("list_members").select("list_id").in("entity_id", ancIds).eq("excluded", false);
  const listIds = [...new Set((mem ?? []).map((m) => m.list_id as number))];
  const { data: listRecs } = listIds.length
    ? await supabase.from("lists").select(LIST_COLS).in("id", listIds)
    : { data: [] };
  let followed = new Set<string>();
  if (user && listIds.length) {
    const { data: f } = await supabase.from("list_follows").select("list_id").eq("user_id", user.id).in("list_id", listIds);
    followed = new Set((f ?? []).map((r) => s(r.list_id)));
  }
  const prog = await progressFor(listIds);
  const all = summarise((listRecs ?? []) as unknown as ListRec[], prog, followed);
  // Signed in: only the lists you follow. Signed out: every list it counts for, so the page isn't empty.
  const lists = user ? all.filter((l) => l.followed) : all;

  // Form = core fields + this category's switches + the union of its lists' switches.
  const [{ data: typeFields }, { data: listFields }, { data: defs }] = await Promise.all([
    supabase.from("entity_type_log_fields").select("field_key,placement,position,label_override,options_override").eq("entity_type_id", e.entity_type_id),
    listIds.length
      ? supabase.from("list_log_fields").select("field_key,placement,position,label_override,options_override").in("list_id", listIds)
      : Promise.resolve({ data: [] }),
    supabase.from("log_field_defs").select("key,label,input_type,options"),
  ]);
  const defMap = new Map((defs ?? []).map((d) => [d.key as string, d]));
  const fields = new Map<string, FieldDef>();
  type Sw = { field_key: string; placement: string; position: number; label_override: string | null; options_override: unknown[] | null };
  for (const f of [...((typeFields ?? []) as Sw[]), ...((listFields ?? []) as Sw[])]) {
    const d = defMap.get(f.field_key);
    if (!d || fields.has(f.field_key)) continue;
    fields.set(f.field_key, {
      key: f.field_key, label: f.label_override ?? (d.label as string), input: d.input_type as string,
      placement: f.placement === "first" ? "first" : "button",
      options: f.options_override ?? ((d.options as unknown[]) ?? []), position: f.position,
    });
  }
  if (!fields.has("status")) fields.set("status", { key: "status", label: "Status", input: "select", placement: "first", options: [], position: 0 });
  if (!fields.has("date")) fields.set("date", { key: "date", label: "When", input: "date", placement: "first", options: [], position: 1 });
  if (!fields.has("visibility")) fields.set("visibility", { key: "visibility", label: "Private", input: "toggle", placement: "button", options: [], position: 99 });

  let logs: { id: string; status: string; occurred_on: string | null; rating: number | null }[] = [];
  if (user) {
    const { data: l } = await supabase.from("logs").select("id,status,occurred_on,rating")
      .eq("user_id", user.id).eq("entity_id", e.id).order("occurred_on", { ascending: false, nullsFirst: false });
    logs = (l ?? []).map((x) => ({ ...x, id: s(x.id) })) as typeof logs;
  }

  const attrs = (e.attributes ?? {}) as Record<string, unknown>;
  return {
    id: s(e.id), name: e.canonical_name as string, slug: e.slug as string, summary: (e.summary as string | null) ?? null,
    categoryKey: type?.key ?? null, categoryName: type?.name ?? null, repeatable: !!type?.repeatable,
    statusLabels: type?.status_labels ?? { logged: "Been here", wishlisted: "Want to go" },
    venues: (attrs.venues as { name: string; city?: string; wikidata?: string }[] | undefined) ?? [],
    generations: (attrs.generations as { from: number; name?: string }[] | undefined) ?? [],
    fields: [...fields.values()].sort((a, b) => a.position - b.position),
    lists, logs, signedIn: !!user,
  };
}

export type ExploreTab = "popular" | "friends" | "new";
export type ExploreList = ListSummary & { followers: number };

/** Explore: lists you don't follow yet, optionally inside one theme, ordered by tab. */
export async function getExplore(themeKey: string | null, tab: ExploreTab) {
  const supabase = await createClient();
  const user = await getUser();

  const { data: themeRows, error: themeErr } = await supabase.from("themes").select("id,key,name,position").order("position");
  const themes = themeErr ? [] : ((themeRows ?? []) as { id: number; key: string; name: string }[]);
  const theme = themes.find((t) => t.key === themeKey) ?? null;

  if (tab === "friends") return { themes, theme, lists: [] as ExploreList[] }; // friendships come later

  let q = supabase.from("lists").select(`${LIST_COLS},created_at`).eq("is_official", true).is("derived_from_entity_id", null);
  if (theme) {
    const { data: ids } = await supabase.from("list_browse_themes").select("list_id").eq("theme_id", theme.id);
    q = q.in("id", (ids ?? []).map((r) => r.list_id as number));
  }
  const { data } = await q.limit(500);
  let recs = (data ?? []) as unknown as (ListRec & { created_at: string })[];
  if (user) {
    const { data: f } = await supabase.from("list_follows").select("list_id").eq("user_id", user.id);
    const followed = new Set((f ?? []).map((r) => s(r.list_id)));
    recs = recs.filter((r) => !followed.has(s(r.id)));
  }
  const ids = recs.map((r) => r.id);
  const [prog, { data: fc }] = await Promise.all([
    progressFor(ids),
    ids.length ? supabase.rpc("list_follower_counts", { p_list_ids: ids }) : Promise.resolve({ data: [] }),
  ]);
  const followers = new Map(((fc ?? []) as { list_id: number; followers: number }[]).map((r) => [s(r.list_id), Number(r.followers)]));
  const created = new Map(recs.map((r) => [s(r.id), r.created_at]));
  const lists: ExploreList[] = summarise(recs, prog, new Set())
    .filter((l) => l.total > 0)
    .map((l) => ({ ...l, followers: followers.get(l.id) ?? 0 }));
  lists.sort((a, b) =>
    tab === "new"
      ? (created.get(b.id) ?? "").localeCompare(created.get(a.id) ?? "")
      : b.followers - a.followers || b.total - a.total || a.name.localeCompare(b.name));
  return { themes, theme, lists: lists.slice(0, 200) };
}
