import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { listMap, pointsMap, type MapData } from "@/lib/geo";
import { APP_NAME } from "@/lib/site";
import { listHref, type PartCount, type PartRef } from "@/lib/list-parts";
import type { ListLook } from "@/lib/categories";
import { MARK_COLS, markOf, webUrl, type MakerFacts, type Mark } from "@/lib/list-mark";

// bigint ids go to the client as strings.
const s = (v: unknown) => (v == null ? "" : String(v));

export type ListSummary = {
  id: string; name: string; slug: string; categoryKey: string | null; look: ListLook;
  done: number; total: number; followed: boolean; mark: Mark | null;
};
/** A list you follow, with a few of its parts as smaller lines below it. */
export type FollowedList = ListSummary & { lines: PartCount[] };
export type ListRow = {
  entityId: string; name: string; slug: string; rank: number | null; ordinal: number | null;
  categoryKey: string; done: boolean; logged: boolean; wished: boolean;
  rating: number | null; year: number | null; country: string | null; via: Via | null;
  /** City, else country; and the year you logged it. */
  place: string | null; loggedYear: number | null;
  /** Why it is on the list, by its maker. */ note: string | null;
};
/** Why a thing without its own log is ticked: your newest log inside it, and how many there are. */
export type Via = { name: string; n: number };

type ListRec = MakerFacts & ListLook & { id: number; name: string; slug: string; catalogues: { entity_types: { key: string } | null } | null };
const LIST_COLS = `id,name,slug,icon,hue,${MARK_COLS},catalogues(entity_types(key))` as const;

/**
 * The signed-in person, once per request. getClaims checks the session token locally
 * (asymmetric signing keys), so it costs no round trip to the Auth server.
 */
export const getUser = cache(async (): Promise<{ id: string } | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  return typeof sub === "string" ? { id: sub } : null;
});

async function progressFor(ids: number[]) {
  if (!ids.length) return new Map<string, { done: number; total: number }>();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_lists_progress_in_parts", { p_list_ids: ids });
  return new Map(((data ?? []) as { list_id: number; done: number; total: number }[])
    .map((r) => [s(r.list_id), { done: r.done, total: r.total }]));
}

function summarise(recs: ListRec[], prog: Map<string, { done: number; total: number }>, followed: Set<string>): ListSummary[] {
  return recs.map((l) => ({
    id: s(l.id), name: l.name, slug: l.slug,
    categoryKey: l.catalogues?.entity_types?.key ?? null, look: { icon: l.icon, hue: l.hue },
    done: prog.get(s(l.id))?.done ?? 0, total: prog.get(s(l.id))?.total ?? 0,
    followed: followed.has(s(l.id)), mark: markOf(l),
  }));
}

/** The lines below your lists: parts you added, and the places where you ticked most. By list id. */
async function linesFor(ids: number[]): Promise<Map<string, PartCount[]>> {
  const out = new Map<string, PartCount[]>();
  if (!ids.length) return out;
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_list_lines", { p_list_ids: ids });
  for (const r of (data ?? []) as { list_id: number; part_id: number; name: string; code: string | null; done: number; total: number }[]) {
    const line = { id: s(r.part_id), name: r.name, code: r.code, done: r.done, total: r.total };
    out.set(s(r.list_id), [...(out.get(s(r.list_id)) ?? []), line]);
  }
  return out;
}

export async function getFollowedLists(): Promise<FollowedList[]> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("list_follows")
    .select(`position, lists(${LIST_COLS})`)
    .eq("user_id", user.id)
    .order("position").order("followed_at");
  const recs = ((data ?? []) as unknown as { lists: ListRec | null }[]).flatMap((r) => (r.lists ? [r.lists] : []));
  const ids = recs.map((r) => r.id);
  const [prog, lines] = await Promise.all([progressFor(ids), linesFor(ids)]);
  return summarise(recs, prog, new Set(ids.map(s))).map((l) => ({ ...l, lines: lines.get(l.id) ?? [] }));
}

export type ListSort = "rank" | "newest" | "oldest" | "az" | "logged" | "stars";
export type ListFilter = "all" | "logged" | "through" | "notyet" | "later";
export const SORT_LABEL: Record<ListSort, string> = {
  rank: "Ranking", newest: "Newest first", oldest: "Oldest first", az: "A to Z", logged: "Logged last", stars: "Your stars",
};
export const FILTER_LABEL: Record<ListFilter, string> = {
  all: "Everything", logged: "Only logged", through: "Only through other logs", notyet: "Only not yet", later: "Only for later",
};
export type ListOpts = { sort?: string; filter?: string; q?: string; all?: boolean; part?: string; from?: number };
type SP = Record<string, string | string[] | undefined>;
/** List settings from the address: sort, filter, q, all, part. */
export function listOpts(sp: SP): ListOpts {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const from = Number(one("from"));
  return {
    sort: one("sort"), filter: one("filter"), q: one("q")?.slice(0, 80), all: one("all") === "1", part: one("part"),
    from: Number.isInteger(from) && from > 0 ? Math.min(from, 1_000_000) : undefined,
  };
}

type ViewRow = {
  id: string; name: string; slug: string; rank: number | null; type: string;
  done: boolean; logged: boolean; wished: boolean; rating: number | null; year: number | null; country: string | null; via?: Via | null;
  place?: string | null; logged_year?: number | null; note?: string | null; street?: string | null;
};

/** Lists longer than this open with a few names and "Show all". */
const LONG = 30;
/** Names shown before "Show all": 8 on a phone, 16 on a computer (the extra 8 are hidden by CSS below 1000 px). */
export const FEW = 8, FEW_DESK = 16;
/** Rows per page once "Show all" is on. */
const PAGE = 500;
const YEAR_FIRST = new Set(["film", "book", "lego_set", "car", "musical"]);

/** One row of part chips. The first belongs to the whole list, the next ones to a continent or country. */
export type PartLevel = { of: { id: string; name: string } | null; parts: { id: string; name: string }[] };

/**
 * One list, ticked and unticked together. A filter hides rows; a part (continent, country or city) changes
 * what counts, so total and count follow it. Sorting, filtering and search run here, so a long list
 * sends only the rows on screen.
 */
/** A branch (McDonald's) is known by its street; plus codes and missing streets keep the full name. */
const BRANCH_TYPES = new Set(["mcdonalds"]);
export function branchName(type: string, name: string, street?: string | null) {
  return BRANCH_TYPES.has(type) && street && !street.includes("+") && /[a-z]/i.test(street) ? street : name;
}

export async function getList(slug: string, opts: ListOpts = {}) {
  const supabase = await createClient();
  const [{ data: rec }, user] = await Promise.all([
    supabase.from("lists")
      .select(`id,name,slug,icon,hue,left_at,taken_down_at,description,default_order,${MARK_COLS},based_on_note,based_on_url,`
        + "maker:organisations!lists_maker_org_id_fkey(name,website),based_on:organisations!lists_based_on_org_id_fkey(name,website),"
        + "catalogues(attribution,licence,source_url,entity_types(key))")
      .eq("slug", slug).maybeSingle(),
    getUser(),
  ]);
  if (!rec) return null;
  type Org = { name: string; website: string | null };
  const l = rec as unknown as MakerFacts & ListLook & {
    left_at: string | null; taken_down_at: string | null;
    id: number; name: string; slug: string; description: string | null; default_order: string | null;
    based_on_note: string | null; based_on_url: string | null; maker: Org | null; based_on: Org | null;
    catalogues: { attribution: string | null; licence: string | null; source_url: string | null; entity_types: { key: string } | null } | null;
  };

  const mine = !!user && l.owner_id === user.id, open = l.visibility !== "private";
  const wanted = opts.part && /^\d{1,18}$/.test(opts.part) ? opts.part : null;
  type PartRow = { entity_id: number; name: string; members: number; part_type?: string; code?: string | null };
  const [{ data: partRows }, { data: trailRows }, followedRes, explainedRes, ownerRes, sharedRes, countRes, joinedRes, linksRes] = await Promise.all([
    supabase.rpc("list_parts", { p_list_id: l.id }),
    wanted ? supabase.rpc("list_part_trail", { p_list_id: l.id, p_part_id: Number(wanted) }) : Promise.resolve({ data: [] }),
    user ? supabase.from("list_follows").select("list_id").eq("user_id", user.id).eq("list_id", l.id).maybeSingle() : Promise.resolve({ data: null }),
    user ? supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "list").eq("subject_id", l.id).maybeSingle() : Promise.resolve({ data: null }),
    l.owner_id ? supabase.from("profiles").select("username,display_name").eq("id", l.owner_id).maybeSingle() : Promise.resolve({ data: null }),
    // The maker of a public list: was the line about sharing on screen, and how many others follow it?
    mine && open ? supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "share").eq("subject_id", l.id).maybeSingle() : Promise.resolve({ data: null }),
    mine && open ? supabase.rpc("list_follower_counts", { p_list_ids: [l.id] }) : Promise.resolve({ data: null }),
    // Somebody else's: did you join it through a link? Your own private one: does anybody else see it?
    user && l.owner_id && !mine ? supabase.from("list_people").select("can_add").eq("list_id", l.id).eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
    mine && !open ? supabase.rpc("my_list_links", { p_list: l.id }) : Promise.resolve({ data: null }),
  ]);
  const joined = joinedRes.data as { can_add: boolean } | null, links = linksRes.data as { look: string | null; add: string | null; people: unknown[] } | null;
  const owner = ownerRes.data as { username: string | null; display_name: string | null } | null;
  const chips = (rows: unknown) => ((rows ?? []) as PartRow[]).map((p) => ({ id: s(p.entity_id), name: p.name }));
  const parts = chips(partRows);
  // The part you look at is in the address; following is always the whole list. Its trail (Amsterdam, Netherlands,
  // Europe) says which chips are lit and which rows open: a continent opens its countries, a country its cities.
  const trail = (trailRows ?? []) as PartRow[];
  const at = trail.find((p) => s(p.entity_id) === wanted) ?? null;
  const part: PartRef | null = at ? { id: s(at.entity_id), name: at.name, code: at.code ?? null } : null;
  const byContinent = ((partRows ?? []) as PartRow[])[0]?.part_type === "continent";
  const up = (...types: string[]) => trail.find((p) => types.includes(p.part_type ?? "") && (!byContinent || p.part_type !== "continent" || parts.some((x) => x.id === s(p.entity_id))));
  const continent = byContinent ? up("continent") : undefined;
  const country = up("country", "territory");
  const [{ data: countryRows }, { data: cityRows }] = await Promise.all([
    continent ? supabase.rpc("list_country_parts", { p_list_id: l.id, p_continent: continent.entity_id }) : Promise.resolve({ data: [] }),
    country ? supabase.rpc("list_city_parts", { p_list_id: l.id, p_country: country.entity_id }) : Promise.resolve({ data: [] }),
  ]);
  const countries = chips(countryRows), cities = chips(cityRows);
  const levels: PartLevel[] = [
    ...(parts.length ? [{ of: null, parts }] : []),
    ...(continent && countries.length > 1 ? [{ of: { id: s(continent.entity_id), name: continent.name }, parts: countries }] : []),
    ...(country && cities.length ? [{ of: { id: s(country.entity_id), name: country.name }, parts: cities }] : []),
  ];
  // On a list you follow, a part can stand on Home as a line below it.
  const onHome = followedRes.data ? ((await linesFor([l.id])).get(s(l.id)) ?? []).map((p) => p.id) : [];

  const catKey = l.catalogues?.entity_types?.key ?? null;
  const filter: ListFilter = (["logged", "through", "notyet", "later"] as const).find((x) => x === opts.filter) ?? "all";
  const q = (opts.q ?? "").trim().slice(0, 80);
  const partId = part ? Number(part.id) : null;
  const ALL_SORTS: ListSort[] = ["rank", "newest", "oldest", "az", "stars", "logged"];
  const asked = ALL_SORTS.find((x) => x === opts.sort) ?? ALL_SORTS.find((x) => x === l.default_order) ?? null;

  // The database sorts, filters and pages; only the rows on screen come back.
  type Page = { total: number; done: number; through?: number; matched: number; ranked: boolean; years: boolean; rated: boolean; rows: ViewRow[] };
  // A failed read (a time limit, say) must not look like an empty list: say so instead.
  let failed = false;
  const page = async (sort: ListSort, limit: number, whole = false) => {
    const { data, error } = await supabase.rpc("my_list_page", {
      p_list_id: l.id, p_part: partId, p_filter: whole ? "all" : filter, p_sort: sort, p_q: whole ? null : q || null,
      p_limit: limit, p_offset: whole ? 0 : opts.from ?? 0,
    });
    if (error) failed = true;
    return (data ?? { total: 0, done: 0, matched: 0, ranked: false, years: false, rated: false, rows: [] }) as Page;
  };
  const limitFor = (total: number) =>
    total > LONG && !q && !opts.all && (filter === "all" || filter === "notyet") ? FEW_DESK : PAGE;

  // First guess: a few rows in "logged last" order, which is how long lists open; short lists then fetch the rest.
  const guess: ListSort = asked ?? "logged";
  const guessLimit = !q && !opts.all && (filter === "all" || filter === "notyet") ? FEW_DESK : PAGE;
  let pg = await page(guess, guessLimit);
  const sorts: ListSort[] = [
    ...(pg.ranked ? ["rank" as const] : []), ...(pg.years ? ["newest" as const, "oldest" as const] : []),
    "az", ...(pg.rated ? ["stars" as const] : []), "logged",
  ];
  const long = pg.total > LONG;
  const start: ListSort = sorts.find((x) => x === l.default_order)
    ?? (pg.ranked ? "rank" : pg.years && YEAR_FIRST.has(catKey ?? "") ? "newest" : long ? "logged" : "az");
  const sort: ListSort = sorts.find((x) => x === opts.sort) ?? start;
  const limit = limitFor(pg.total);
  // One more call only when the first guessed the order or the page size wrong.
  if (sort !== guess || pg.rows.length > limit || (pg.rows.length < limit && pg.matched > pg.rows.length + (opts.from ?? 0))) {
    pg = await page(sort, limit);
  }
  const rowsIn = pg.rows.slice(0, limit);
  const { total, done, matched } = pg;
  const cut = limit === FEW_DESK && matched > FEW_DESK + 2;
  const more = !cut && matched > (opts.from ?? 0) + rowsIn.length ? (opts.from ?? 0) + rowsIn.length : null;

  // Map only where it helps: countries as shapes, or places as dots (grouped when there are very many).
  let map: MapData | null = null;
  if (catKey === "country") {
    const all = await page("az", PAGE, true);
    map = listMap(all.rows, { aspect: 1.6 });
  } else if (catKey !== "continent") {
    const { data: pts } = await supabase.rpc("my_list_points", { p_list_id: l.id, p_part: partId, p_max: 4000 });
    const p = pts as { count: number; points: [number, number, number, number][] } | null;
    if (p && p.count >= 2 && p.count > total / 2) map = pointsMap(p.points, 1.6);
  }

  const list: ListRow[] = rowsIn.map((r) => ({
    entityId: r.id, name: branchName(r.type, r.name, r.street), slug: r.slug, rank: r.rank, ordinal: null, categoryKey: r.type,
    done: r.done, logged: r.logged, wished: r.wished, rating: r.rating, year: r.year, country: r.country, via: r.via ?? null, place: r.place ?? null, loggedYear: r.logged_year ?? null, note: r.note ?? null,
  }));
  return {
    id: s(l.id), name: l.name, slug: l.slug, description: l.description, categoryKey: catKey,
    followed: !!followedRes.data, signedIn: !!user, mine, onlyMe: !open, look: { icon: l.icon, hue: l.hue },
    /** Its maker took it back; only those who followed it still see it. */ left: !!l.left_at, takenDown: !!l.taken_down_at,
    /** Private, and you came in through its link. */ guest: !open && !!joined, canAdd: !!joined?.can_add,
    shared: !!links && (!!links.look || !!links.add || links.people.length > 0),
    showShare: mine && open && !sharedRes.data, followers: Number((countRes.data as { followers: number }[] | null)?.[0]?.followers ?? 0), ranked: sort === "rank", failed,
    // The line about things that were ticked already: once, when you follow the list.
    through: pg.through ?? 0, explainThrough: !!followedRes.data && !explainedRes.data,
    rows: list, done, total, matched, cut, long, map, more,
    sort, sorts, filter, q: opts.q ?? "", part, levels, trail: trail.map((p) => s(p.entity_id)), onHome,
    mark: markOf(l),
    about: {
      by: l.left_at ? { kind: "person" as const, name: "Somebody", url: null } : l.owner_id
        ? { kind: "person" as const, name: owner?.display_name || owner?.username || `Someone on ${APP_NAME}`, url: owner?.username ? `/u/${owner.username}` : null }
        : l.maker ? { kind: "organisation" as const, name: l.maker.name, url: webUrl(l.maker.website) }
        : { kind: "pinpoint" as const, name: APP_NAME, url: null },
      source: l.based_on || l.based_on_note
        ? { org: l.based_on?.name ?? null, note: l.based_on_note, url: webUrl(l.based_on_url) ?? webUrl(l.based_on?.website) }
        : null,
      data: l.catalogues?.attribution
        ? { text: l.catalogues.attribution, licence: l.catalogues.licence, url: webUrl(l.catalogues.source_url) }
        : null,
    },
  };
}

export type EntityImage = {
  kind: "photo" | "outline" | "shape"; storage_path: string | null; sizes: number[];
  svg_path: string | null; svg_viewbox: string | null;
  source: string; source_url: string; title: string | null; author: string | null;
  licence: string; licence_url: string | null; changes: string | null;
  /** Where the photo's subject sits, 0 to 1 from the left and top; the crop keeps it in view. */
  focus_x: number | null; focus_y: number | null;
};

export type EntityLog = {
  id: string; status: string; occurred_on: string | null; rating: number | null;
  year: number | null; month: number | null; day: number | null;
  note: string; private: boolean; mode: string; fields: Record<string, unknown>; companions: string[]; createdAt: string;
};

export type OwnPhoto = { id: string; logId: string; path: string; url: string };

export type FieldDef = {
  key: string; label: string; input: string; placement: "first" | "button";
  options: unknown[]; position: number;
};

export async function getEntity(id: string) {
  const supabase = await createClient();
  const [{ data: e }, user, { data: anc }, { data: img }, { data: at }] = await Promise.all([
    supabase
      .from("entities")
      .select("id,canonical_name,slug,summary,attributes,status,entity_type_id,entity_types(key,name,repeatable,status_labels)")
      .eq("id", id).maybeSingle(),
    getUser(),
    supabase.from("containment_closure").select("ancestor_id").eq("descendant_id", id),
    // The picture is read here only: one row by entity id, never in list or search queries.
    supabase.from("entity_images")
      .select("kind,storage_path,sizes,svg_path,svg_viewbox,source,source_url,title,author,licence,licence_url,changes,focus_x,focus_y")
      .eq("entity_id", id).maybeSingle(),
    // Through its parts too: a World Heritage Site with parts has no country of its own.
    supabase.rpc("thing_countries", { p_id: Number(id) }),
  ]);
  if (!e) return null;
  const type = (e as unknown as { entity_types: { key: string; name: string; repeatable: boolean; status_labels: Record<string, string> } }).entity_types;

  // Lists this thing counts for: lists whose members contain it (closure), followed ones first.
  const ancIds = [...new Set((anc ?? []).map((a) => a.ancestor_id as number).concat([e.id as number]))];
  const { data: mem } = await supabase.from("list_members").select("list_id").in("entity_id", ancIds).eq("excluded", false);
  const listIds = [...new Set((mem ?? []).map((m) => m.list_id as number))];
  const [{ data: listRecs }, { data: f }, prog] = await Promise.all([
    listIds.length ? supabase.from("lists").select(LIST_COLS).in("id", listIds) : Promise.resolve({ data: [] }),
    user && listIds.length
      ? supabase.from("list_follows").select("list_id").eq("user_id", user.id).in("list_id", listIds)
      : Promise.resolve({ data: [] }),
    progressFor(listIds),
  ]);
  const followed = new Set(((f ?? []) as { list_id: number }[]).map((r) => s(r.list_id)));
  const all = summarise((listRecs ?? []) as unknown as ListRec[], prog, followed);
  // Signed in: only the lists you follow. Signed out: every list it counts for, so the page isn't empty.
  const lists = user ? all.filter((l) => l.followed) : all;

  // Form = core fields + this category's switches + those of the lists you follow or made. Anyone can make a list,
  // so somebody else's never adds a question to your form.
  const formLists = user
    ? ((listRecs ?? []) as unknown as ListRec[]).filter((l) => l.owner_id === user.id || followed.has(s(l.id))).map((l) => l.id)
    : [];
  const [{ data: typeFields }, { data: listFields }, { data: defs }] = await Promise.all([
    supabase.from("entity_type_log_fields").select("field_key,placement,position,label_override,options_override").eq("entity_type_id", e.entity_type_id),
    formLists.length
      ? supabase.from("list_log_fields").select("field_key,placement,position,label_override,options_override").in("list_id", formLists)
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

  let logs: EntityLog[] = [];
  let l0: Record<string, unknown>[] = [];
  if (user) {
    const { data: l } = await supabase.from("logs")
      .select("id,status,occurred_on,occurred_precision,rating,note,visibility,mode,fields,created_at,log_companions(companion_name),log_photos(id,storage_path,position)")
      .eq("user_id", user.id).eq("entity_id", e.id)
      .order("occurred_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
    l0 = (l ?? []) as Record<string, unknown>[];
    logs = l0.map((x) => {
      const d = (x.occurred_on as string | null) ?? null, pr = x.occurred_precision as string;
      return {
        id: s(x.id), status: x.status as string, occurred_on: d, rating: (x.rating as number | null) ?? null,
        year: d ? Number(d.slice(0, 4)) : null,
        month: d && (pr === "month" || pr === "day") ? Number(d.slice(5, 7)) : null,
        day: d && pr === "day" ? Number(d.slice(8, 10)) : null,
        note: (x.note as string | null) ?? "", private: x.visibility === "private",
        mode: x.mode && x.mode !== "default" ? (x.mode as string) : "",
        fields: (x.fields as Record<string, unknown>) ?? {},
        companions: ((x.log_companions as { companion_name: string }[] | null) ?? []).map((c) => c.companion_name),
        createdAt: x.created_at as string,
      };
    });
  }

  // Your own photos: private bucket, so short-lived signed links, made in one call.
  let photos: OwnPhoto[] = [];
  if (user && l0.length) {
    const rows = l0.flatMap((x) => ((x.log_photos as { id: number; storage_path: string; position: number }[] | null) ?? [])
      .map((p) => ({ id: s(p.id), logId: s(x.id), path: p.storage_path, position: p.position })))
      .sort((a, b) => a.position - b.position);
    if (rows.length) {
      const { data: signed } = await supabase.storage.from("log-photos").createSignedUrls(rows.map((r) => r.path), 3600);
      photos = rows.flatMap((r, i) => (signed?.[i]?.signedUrl ? [{ id: r.id, logId: r.logId, path: r.path, url: signed[i].signedUrl }] : []));
    }
  }

  // Things people added are "draft" or "unchecked" until Pinpoint checked them; their maker may still change them.
  const mine = !!user && e.status !== "active" && (await supabase.rpc("is_my_thing", { p_id: e.id })).data === true;

  // Ticked through something else, and not told before on this page.
  let via: Via | null = null;
  if (user && !logs.some((l) => l.status === "logged")) {
    const [{ data: t }, { data: told }] = await Promise.all([
      supabase.rpc("my_through", { p_entity_id: e.id, p_limit: 1 }),
      supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "entity").eq("subject_id", e.id).maybeSingle(),
    ]);
    const r = t as { n: number; items: { name: string }[] } | null;
    if (r?.n && !told) via = { name: r.items[0].name, n: r.n };
  }

  const attrs = (e.attributes ?? {}) as Record<string, unknown>;
  return {
    id: s(e.id), name: e.canonical_name as string, slug: e.slug as string, summary: (e.summary as string | null) ?? null,
    categoryKey: type?.key ?? null, categoryName: type?.name ?? null, repeatable: !!type?.repeatable,
    statusLabels: type?.status_labels ?? { logged: "Done", wishlisted: "For later" },
    venues: (attrs.venues as { name: string; city?: string; wikidata?: string }[] | undefined) ?? [],
    generations: (attrs.generations as { from: number; name?: string }[] | undefined) ?? [],
    facts: withCountry(factsFor(type?.key ?? null, attrs), ((at ?? []) as { name: string }[]).map((c) => c.name)),
    image: (img as EntityImage | null) ?? null,
    fields: [...fields.values()].sort((a, b) => a.position - b.position),
    lists, logs, photos, via, mine, signedIn: !!user,
  };
}

/** The country closes the line of facts, unless one of them names it already. */
function withCountry(facts: string[], countries: string[]): string[] {
  if (countries.length > 3) return [...facts, `${countries.length} countries`];
  const extra = countries.filter((c) => !facts.some((f) => f.split(", ").includes(c)));
  return extra.length ? [...facts, extra.join(", ")] : facts;
}

/** One line of facts we already have, per category. Missing ones are left out. */
function factsFor(key: string | null, a: Record<string, unknown>): string[] {
  const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en") : null);
  const t = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const out: (string | null)[] =
    key === "climb" ? [a.height_m != null ? `${n(a.height_m)} m` : null, t(a.area), t(a.known_for)]
    : key === "stadium" ? [Array.isArray(a.clubs) && a.clubs.length ? (a.clubs as string[]).slice(0, 3).join(", ") : null,
        a.capacity != null ? `${n(a.capacity)} seats` : null]
    : key === "book" ? [t(a.author), a.year != null ? `Prize ${a.year}` : null]
    : key === "film" ? [t(a.released) ? `Released ${t(a.released)}` : null]
    : key === "museum" ? [t(a.area), t(a.museum_type)]
    : key === "festival" ? [t(a.town), t(a.usual_month), a.first_year != null ? `Since ${a.first_year}` : null]
    : key === "race_track" ? [t(a.town), a.length_km != null ? `${n(a.length_km)} km` : null,
        a.f1_first_year != null ? `F1 ${a.f1_first_year}${a.f1_last_year && a.f1_last_year !== a.f1_first_year ? `–${a.f1_last_year}` : ""}` : null]
    : key === "rail_journey" ? [t(a.from) && t(a.to) ? `${t(a.from)} to ${t(a.to)}` : null, a.length_km != null ? `${n(a.length_km)} km` : null]
    : key === "musical" ? [a.first_year != null ? `Since ${a.first_year}` : null]
    : key === "restaurant" ? [t(a.city), a.michelin_three_stars_since != null ? `Three stars since ${a.michelin_three_stars_since}` : null]
    : [];
  return out.filter((x): x is string => !!x);
}

export type ExploreTab = "popular" | "friends" | "new";
export type ExploreList = ListSummary & { followers: number; mine: boolean };

/** Explore: lists you don't follow yet, optionally inside one theme, ordered by tab. */
export async function getExplore(themeKey: string | null, tab: ExploreTab) {
  const supabase = await createClient();
  const user = await getUser();
  // Pinpoint's lists, lists people made for everyone, and your own.
  const open = `is_official.eq.true,and(owner_id.not.is.null,visibility.eq.public,review_state.neq.declined)${user ? `,owner_id.eq.${user.id}` : ""}`;
  const [{ data: themeRows, error: themeErr }, { data: browse }, { data: shown }] = await Promise.all([
    supabase.from("themes").select("id,key,name,position").order("position"),
    supabase.from("list_browse_themes").select("theme_id,list_id"),
    supabase.from("lists").select("id").or(open).is("derived_from_entity_id", null).order("is_official", { ascending: false }).limit(1000),
  ]);
  // Only themes that hold at least one list.
  const shownIds = new Set(((shown ?? []) as { id: number }[]).map((r) => s(r.id)));
  const withLists = new Set(((browse ?? []) as { theme_id: number; list_id: number }[])
    .filter((r) => shownIds.has(s(r.list_id))).map((r) => r.theme_id));
  const themes = themeErr ? [] : ((themeRows ?? []) as { id: number; key: string; name: string }[]).filter((t) => withLists.has(t.id));
  const theme = themes.find((t) => t.key === themeKey) ?? null;

  // How many of your friends follow each list. Lists they hide are left out.
  const byFriends = new Map<string, number>();
  if (tab === "friends") {
    const { data: rows } = user ? await supabase.rpc("my_friends_lists") : { data: [] };
    for (const r of (rows ?? []) as { list_id: number; friends: number }[]) byFriends.set(s(r.list_id), Number(r.friends));
    if (!byFriends.size) return { themes, theme, lists: [] as ExploreList[] };
  }

  let q = supabase.from("lists").select(`${LIST_COLS},is_official,created_at`).or(open).is("derived_from_entity_id", null);
  if (theme) {
    const { data: ids } = await supabase.from("list_browse_themes").select("list_id").eq("theme_id", theme.id);
    q = q.in("id", (ids ?? []).map((r) => r.list_id as number));
  }
  if (tab === "friends") q = q.in("id", [...byFriends.keys()]);
  const { data } = await q.order(tab === "new" ? "created_at" : "is_official", { ascending: false }).limit(500);
  let recs = (data ?? []) as unknown as (ListRec & { is_official: boolean; created_at: string })[];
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
  const rec = new Map(recs.map((r) => [s(r.id), r]));
  const lists: ExploreList[] = summarise(recs, prog, new Set())
    .map((l) => ({ ...l, followers: followers.get(l.id) ?? 0, mine: !!user && rec.get(l.id)?.owner_id === user.id }))
    .filter((l) => l.total > 0 || l.mine);
  lists.sort((a, b) =>
    tab === "friends" ? byFriends.get(b.id)! - byFriends.get(a.id)! || b.followers - a.followers || a.name.localeCompare(b.name)
      : tab === "new"
      ? (rec.get(b.id)?.created_at ?? "").localeCompare(rec.get(a.id)?.created_at ?? "")
      : b.followers - a.followers || Number(rec.get(b.id)?.is_official) - Number(rec.get(a.id)?.is_official) || a.total - b.total || a.name.localeCompare(b.name));
  return { themes, theme, lists: lists.slice(0, 200) };
}

export type SearchHit = { id: string; name: string; slug: string; type: string; category: string; done: boolean; logged: boolean; country: string | null };
/** A list found by name, or a part of one found by its place. */
export type SearchList = {
  key: string; name: string; href: string; part: PartRef | null;
  categoryKey: string | null; look: ListLook; done: number; total: number; mark: Mark | null;
};

/** Search things (name or alias, accents ignored) and lists. Category narrows the things. */
export async function search(q: string, categoryKey: string | null) {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return { things: [] as SearchHit[], lists: [] as SearchList[], categories: [] as string[] };
  const supabase = await createClient();
  const user = await getUser();
  const [{ data: all }, { data: listRecs }, { data: mine }, { data: partHits }] = await Promise.all([
    supabase.rpc("search_things", { p_q: term, p_category: null, p_limit: 60 }),
    supabase.rpc("search_lists", { p_q: term, p_limit: 6 })
      .then(async ({ data: ids }) => {
        const listIds = ((ids ?? []) as (number | { search_lists: number })[]).map((x) => (typeof x === "number" ? x : x.search_lists));
        return listIds.length ? supabase.from("lists").select(LIST_COLS).in("id", listIds) : { data: [] };
      }),
    user ? supabase.from("logs").select("entity_id").eq("user_id", user.id).eq("status", "logged") : Promise.resolve({ data: [] }),
    supabase.rpc("search_list_parts", { p_q: term, p_limit: 6 }),
  ]);
  const own = new Set(((mine ?? []) as { entity_id: number }[]).map((r) => s(r.entity_id)));
  const hits = ((all ?? []) as Omit<SearchHit, "logged">[]).map((h) => ({ ...h, logged: own.has(h.id) }));
  // Chips: the categories found, most hits first.
  const counts = new Map<string, number>();
  for (const h of hits) counts.set(h.category, (counts.get(h.category) ?? 0) + 1);
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const recs = (listRecs ?? []) as unknown as ListRec[];
  // Parts of lists found by their place ("mcdonalds netherlands"), below the lists themselves.
  const found = (partHits ?? []) as { list_id: number; part_id: number; name: string; code: string | null }[];
  const { data: partLists } = found.length
    ? await supabase.from("lists").select(LIST_COLS).in("id", [...new Set(found.map((p) => p.list_id))])
    : { data: [] };
  const byId = new Map(((partLists ?? []) as unknown as ListRec[]).map((l) => [l.id, l]));
  const [prog, { data: partProg }] = await Promise.all([
    progressFor(recs.map((r) => r.id)),
    found.length
      ? supabase.rpc("my_parts_progress", { p_list_ids: found.map((p) => p.list_id), p_part_ids: found.map((p) => p.part_id) })
      : Promise.resolve({ data: [] }),
  ]);
  const partCounts = new Map(((partProg ?? []) as { list_id: number; part_id: number; done: number; total: number }[])
    .map((r) => [`${r.list_id}-${r.part_id}`, r]));
  const parts: SearchList[] = found.flatMap((p) => {
    const l = byId.get(p.list_id), key = `${p.list_id}-${p.part_id}`, c = partCounts.get(key);
    return l && c ? [{
      key, name: l.name, href: listHref(l.slug, s(p.part_id)), part: { id: s(p.part_id), name: p.name, code: p.code },
      categoryKey: l.catalogues?.entity_types?.key ?? null, look: { icon: l.icon, hue: l.hue }, done: c.done, total: c.total, mark: markOf(l),
    }] : [];
  });
  return {
    things: (categoryKey ? hits.filter((h) => h.category === categoryKey) : hits).slice(0, 40),
    lists: [
      ...summarise(recs, prog, new Set()).filter((l) => l.total > 0).map((l) => ({ ...l, key: l.id, href: listHref(l.slug), part: null })),
      ...parts,
    ],
    categories,
  };
}
