import * as put from "./answers.ts";
import { backPath, backsPath, headPath, inSpans, openShelf, piecePath, readSpans, type BackRow, type Backs, type Shelf, type ShelfHead, type ShelfPiece, type Spans } from "./files.ts";

/**
 * Stands between the app and the database: a question about a list that is mostly in files is asked of both, and everything else
 * goes on untouched. So no page has to know which lists have files (README in scripts/shelves).
 */

type Json = Record<string, unknown>;
type State = { list: string; release: string; ids: Spans; off: Spans; moved: Map<string, string> };
type Said = { list: string; release: string; ids: string; off: string; moved: [string, string][] };
export type Files = <T>(path: string) => Promise<T>;

/** Questions about one list. */
const OF_LIST = new Set(["my_list_page", "my_long_list_page", "list_map_view", "my_list_points", "my_list_map", "my_list_things", "list_same_place", "list_facts", "list_close_by", "list_has_close", "start_things"]);
/** Questions through everything. */
const OF_ALL = new Set(["search_things", "search_close", "admin_find", "my_log_things", "my_offline_things", "my_match", "my_match_ours"]);
/** Questions about things that may be in a file and that have nothing to say about those: no log, no photo, no choices. */
export const NO_NEWS = new Set([
  "my_through", "thing_friends", "log_choices_of", "find_log_choices", "venue_uses", "my_moments", "my_way_tick", "my_together", "my_badge_of", "my_finish", "is_my_thing", "my_lists_for", "my_on_lists",
  "said_on_things", "start_rows", "thing_lists", "note_pace", "note_missed", "note_slips", "lines_from", "my_same_list", "my_import_lists", "with_shelf", "off_shelf", "shelf_state",
]);
/** Whose p_id is a thing. Elsewhere it is a list, a suggestion or a waiting list. */
export const BY_ID = new Set(["admin_entity", "admin_double_thing", "admin_save_entity", "admin_save_photo", "admin_remove_thing", "admin_reopen", "admin_settle_thing", "admin_use_source", "my_save_thing", "my_thing_details", "entity_ancestors"]);
const NAMES = /^(p_)?(id|ids|entity|entity_id|things?|from|into|a|b|others|yes|no|only|items|rows|cases|merged|as)$/;

/** Everything in a question that can be the number of a thing. */
export function numbersIn(fn: string, x: unknown, name = "", out = new Set<number>()): Set<number> {
  if (Array.isArray(x)) for (const y of x) numbersIn(fn, y, name, out);
  else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) numbersIn(fn, y, k, out);
  else if (NAMES.test(name) && (name !== "p_id" || BY_ID.has(fn)) && (typeof x === "number" || (typeof x === "string" && /^\d{1,15}$/.test(x)))) out.add(Number(x));
  return out;
}

export function shelves({ base, key, files, asked = {}, failed = () => {} }: { /** Where the database answers, with a slash behind it. */ base: string; key: string; files: Files; /** How the question which lists have files may be kept. */ asked?: RequestInit; failed?: (e: unknown) => void }) {
  let states: State[] = [], at = -Infinity, asking: Promise<void> | null = null;
  const open = new Map<string, Promise<Shelf>>(), firsts = new Map<string, Promise<Backs>>(), kinds = new Map<string, { at: number; row: Promise<Json> }>();

  const hear = (said: Said[]) => { states = said.map((s) => ({ list: s.list, release: s.release, ids: readSpans(s.ids), off: readSpans(s.off), moved: new Map(s.moved) })); at = Date.now(); };
  /** Which lists have files. Every answer about one says so again, so this only has to notice a new one. */
  async function know(send: typeof fetch) {
    if (Date.now() - at < 30_000) return;
    asking ??= (async () => {
      const res = await send(`${base}rpc/shelf_state`, { ...asked, headers: { apikey: key } });
      // Not there yet: the same as no files at all.
      if (res.ok) hear(await res.json() as Said[]); else if (res.status === 404) hear([]);
    })().catch(failed).finally(() => { asking = null; });
    if (at === -Infinity) await asking;
  }
  function once<T>(from: Map<string, Promise<T>>, name: string, make: () => Promise<T>): Promise<T> {
    let x = from.get(name);
    if (!x) { from.set(name, x = make()); x.catch(() => { if (from.get(name) === x) from.delete(name); }); }
    return x;
  }
  const shelfOf = (s: State) => once(open, `${s.list} ${s.release}`, async () => {
    const head = await files<ShelfHead>(headPath(s.list, s.release)), pieces = await Promise.all(Array.from({ length: head.pieces }, (_, i) => files<ShelfPiece>(piecePath(s.list, s.release, i))));
    // An older release of this list is done with.
    for (const old of open.keys()) if (old.startsWith(`${s.list} `) && old !== `${s.list} ${s.release}`) open.delete(old);
    return openShelf(head, pieces);
  });
  const viewOf = async (s: State): Promise<put.View> => ({ shelf: await shelfOf(s), off: s.off, moved: s.moved });
  /** Only in a file, as far as this server knows. */
  const homeOf = (id: number) => states.find((s) => inSpans(s.ids, id) && !inSpans(s.off, id));
  const json = (x: unknown, one = false) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": one ? "application/vnd.pgrst.object+json" : "application/json" } });

  /** The usual answer with what the app needs to put the files in between, or what went wrong. */
  async function ask(send: typeof fetch, init: RequestInit | undefined, fn: string, args: Json): Promise<put.Asked | Response> {
    const res = await send(`${base}rpc/with_shelf`, { ...init, method: "POST", body: JSON.stringify({ p_fn: fn, p_args: args }) });
    if (!res.ok) return res;
    const got = await res.json() as put.Asked & { state: Said[] };
    hear(got.state);
    return got;
  }

  async function page(send: typeof fetch, init: RequestInit | undefined, s: State, a: Json, long: boolean): Promise<Json | Response> {
    const want = Math.min(500, Math.max(1, Number(a.p_limit ?? 16))) + Math.max(0, Number(a.p_offset ?? 0));
    let all: put.Asked | null = null;
    // All that can come before the last row asked for: hardly ever more than one question, because the database holds the smaller part.
    for (let from = 0; from < want; from += 500) {
      const got = await ask(send, init, "page", { ...a, p_limit: Math.min(500, want - from), p_offset: from });
      if (got instanceof Response) return got;
      const rows = (got.answer as { rows: Json[] }).rows;
      if (!all) all = got;
      else {
        (all.answer as { rows: Json[] }).rows.push(...rows);
        for (const k of ["keys", "far"]) if (got.more[k]) all.more[k] = { ...all.more[k] as Json, ...got.more[k] as Json };
        if (got.more.near) all.more.near = [...all.more.near as string[], ...got.more.near as string[]];
      }
      if (rows.length < 500) break;
    }
    const now = states.find((x) => x.list === s.list);
    return now ? put.page(await viewOf(now), a, all!, long) : all!.answer as Json;
  }

  async function aboutList(send: typeof fetch, init: RequestInit | undefined, fn: string, a: Json, s: State): Promise<Response> {
    // Opened while the database answers.
    shelfOf(s).catch(() => {});
    if (fn === "my_list_page" || fn === "my_long_list_page") {
      const x = await page(send, init, s, a, fn === "my_long_list_page");
      return x instanceof Response ? x : json(x);
    }
    const got = await ask(send, init, fn, a);
    if (got instanceof Response) return got;
    const now = states.find((x) => x.list === s.list);
    if (!now) return json(got.answer);
    const v = await viewOf(now);
    switch (fn) {
      case "list_map_view": return json(put.mapView(v, a, got));
      case "my_list_points": return json(put.points(v, a, got));
      case "my_list_map": return json(put.map(v, a, got));
      case "my_list_things": return json(put.things(v, a, got));
      case "list_same_place": return json(put.samePlace(v, a, got));
      case "list_facts": return json(put.facts(v, a, got));
      case "list_close_by": return json(put.closeBy(v, a, got));
      case "list_has_close": return json(put.hasClose(v, a, got));
      default: return json(await put.start(v, got, async (lat, lng) => {
        const x = await page(send, init, now, { p_list_id: Number(s.list), p_sort: "near", p_limit: 40, p_lat: lat, p_lng: lng }, true);
        if (x instanceof Response) throw new Error(`with_shelf: ${x.status}`);
        return x.rows as Json[];
      }));
    }
  }

  async function aboutAll(send: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, fn: string, a: Json): Promise<Response> {
    const opening = Promise.all(states.map(viewOf)).catch((e) => { failed(e); return null; });
    let got: put.Asked;
    if (fn === "my_match" || fn === "my_match_ours") {
      const res = await send(input, init);
      if (!res.ok) return res;
      got = { answer: await res.json(), more: {} };
    } else {
      const x = await ask(send, init, fn, a);
      if (x instanceof Response) return x;
      got = x;
    }
    // Without the files there is still what the database knows.
    const vs = await opening && await Promise.all(states.map(viewOf)).catch(() => null);
    if (!vs?.length || !got.answer) return json(got.answer);
    const answer = { search_things: () => put.search(vs, a, got), search_close: () => put.searchClose(vs, a, got), admin_find: () => put.find(vs, a, got), my_log_things: () => put.plus(vs, a, got), my_offline_things: () => put.offline(vs, got), my_match: () => put.match(vs, got), my_match_ours: () => put.match(vs, got) }[fn]!;
    return json(answer());
  }

  /** Puts things back into the database before somebody does something with them. */
  async function takeOff(send: typeof fetch, init: RequestInit | undefined, ids: number[]): Promise<Response | null> {
    const wanted = new Map<string, { s: State; ids: Set<number> }>();
    for (const id of ids) {
      const s = homeOf(id);
      if (!s) continue;
      const first = await once(firsts, `${s.list} ${s.release}`, () => files<Backs>(backsPath(s.list, s.release)));
      let n = 0;
      while (n + 1 < first.length && first[n + 1] <= id) n++;
      const path = backPath(s.list, s.release, n), had = wanted.get(path);
      if (had) had.ids.add(id); else wanted.set(path, { s, ids: new Set([id]) });
    }
    if (!wanted.size) return null;
    const rows = (await Promise.all([...wanted].map(async ([path, w]) => (await files<BackRow[]>(path)).filter(([row]) => w.ids.has(Number(/^\{"id":(\d+)/.exec(row)?.[1])))))).flat();
    for (let i = 0; i < rows.length; i += 500) {
      const part = rows.slice(i, i + 500), res = await send(`${base}rpc/off_shelf`, { ...init, method: "POST", body: JSON.stringify({ p_rows: part.map((r) => r[0]), p_marks: part.map((r) => r[1]) }) });
      if (!res.ok) return res;
    }
    for (const { s, ids: gone } of wanted.values()) s.off = [...s.off, ...[...gone].map((id): [number, number] => [id, id + 1])].sort((a, b) => a[0] - b[0]);
    return null;
  }

  /** A question for rows of a table, with those of things in files added when they aren't in the database. */
  async function rows(send: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, table: string, q: URLSearchParams): Promise<Response> {
    const name = table === "entities" ? "id" : "entity_id", filter = q.get(name) ?? "", ids = [...filter.matchAll(/\d+/g)].map((m) => Number(m[0])).filter((id) => homeOf(id)), res = await send(input, init);
    // Only questions we know how to answer: these numbers, on these lists.
    const rest = [...q].filter(([k]) => ![name, "select", "order", "limit"].includes(k)), list = /^(eq|in)\./.test(q.get("list_id") ?? "") ? new Set(q.get("list_id")!.match(/\d+/g)) : null;
    if (!ids.length || !/^(eq|in)\./.test(filter) || (rest.some(([k, x]) => !(k === "list_id" && list) && !(k === "excluded" && x === "eq.false") && !(k === "lat" && x === "not.is.null")))) return res;
    const one = new Headers(init?.headers).get("accept")?.includes("pgrst.object") ?? false;
    if (!res.ok && !(one && res.status === 406)) return res;
    const there = res.ok ? [await res.json()].flat() as Json[] : [], columns = (q.get("select") ?? "*").split(/,(?![^(]*\))/), idAt = columns.find((c) => c === name || c.endsWith(`:${name}`))?.split(":")[0];
    if (there.length && !idAt) return json(one ? there[0] : there, one);
    const have = new Set(there.map((r) => Number(r[idAt!]))), out = [...there];
    for (const id of ids) {
      const s = homeOf(id);
      if (!s || have.has(id)) continue;
      const v = await viewOf(s), r = v.shelf.byId.get(id);
      if (!r || (table !== "entities" && list && !list.has(s.list))) continue;
      const row = put.entity(v, r), all = table === "entities" ? [row] : table === "list_members" ? [{ list_id: Number(s.list), entity_id: id, excluded: false, rank: null, note: null, lat: r.lat, lng: r.lng, sort_key: r.sort, year_num: row.year_num }]
        : put.partsOf(v, r).map((place) => ({ list_id: Number(s.list), entity_id: id, place_id: place }));
      for (const x of all as Json[]) {
        const made: Json = {};
        for (const c of columns) {
          const [, as, col, inside] = /^(?:([a-z_]+):)?([a-z_*]+)(?:![a-z_]+)?(?:\((.*)\))?$/.exec(c) ?? [];
          if (inside !== undefined) made[as ?? col] = col === "entity_types" ? await kindOf(send, init, v.shelf.head.type.id, inside) : null;
          else if (col === "*") Object.assign(made, x); else made[as ?? col] = x[col] ?? null;
        }
        out.push(made);
      }
    }
    if (one && !out.length) return res;
    return json(one ? out[0] : out, one);
  }
  /** The category, which is the same for all of them. */
  function kindOf(send: typeof fetch, init: RequestInit | undefined, id: number, columns: string): Promise<Json> {
    const name = `${id} ${columns}`, had = kinds.get(name);
    if (had && Date.now() - had.at < 300_000) return had.row;
    const row = send(`${base}entity_types?id=eq.${id}&select=${encodeURIComponent(columns)}`, { ...init, method: "GET", body: undefined }).then(async (r) => { if (!r.ok) throw new Error(`entity_types: ${r.status}`); return [await r.json()].flat()[0] as Json; });
    kinds.set(name, { at: Date.now(), row });
    row.catch(() => kinds.delete(name));
    return row;
  }

  /** The lists that have files. */
  const lists = async (send: typeof fetch): Promise<string[]> => { await know(send); return states.map((s) => s.list); };
  /** What `send` does, with the files put in between. */
  const between = (send: typeof fetch): typeof fetch => async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(base)) return send(input, init);
    await know(send);
    if (!states.length) return send(input, init);
    const [path, query = ""] = url.slice(base.length).split("?"), method = init?.method ?? "GET", fn = path.startsWith("rpc/") ? path.slice(4) : null;
    try {
      if (method === "GET") return ["entities", "list_members", "list_member_places"].includes(path) ? await rows(send, input, init, path, new URLSearchParams(query)) : await send(input, init);
      if (method === "HEAD" || typeof init?.body !== "string" || (fn && NO_NEWS.has(fn))) return await send(input, init);
      const a = JSON.parse(init.body) as Json;
      if (fn && OF_LIST.has(fn)) {
        const s = states.find((x) => x.list === String(a.p_list_id ?? a.p_list));
        return s ? await aboutList(send, init, fn, a, s) : await send(input, init);
      }
      if (fn && OF_ALL.has(fn)) return await aboutAll(send, input, init, fn, a);
      const s = fn === "thing_countries" || fn === "thing_list_reach" ? homeOf(Number(a.p_id)) : undefined;
      if (s) {
        const v = await viewOf(s), r = v.shelf.byId.get(Number(a.p_id));
        if (r && fn === "thing_countries") return json(put.countries(v, r));
        if (r) { const got = await ask(send, init, "thing_list_reach", { p_list: Number(s.list), p_up: r.trail.up.map((i) => v.shelf.head.places[i][0]) }); return got instanceof Response ? got : json(got.answer); }
      }
      if (fn === "thing_countries" || fn === "thing_list_reach") return await send(input, init);
      // Whoever isn't signed in can't do anything with a thing.
      if ((new Headers(init.headers).get("authorization") ?? `Bearer ${key}`) === `Bearer ${key}`) return await send(input, init);
      const ids = [...numbersIn(fn ?? path, a)].filter((id) => homeOf(id));
      if (fn === "my_add_missing") {
        // The database looks at what is close by, for the same place and for the city.
        const near = states.find((x) => x.list === String(a.p_list)), spot = a.p_item as { lat?: number; lng?: number } | null;
        if (near && spot?.lat != null && spot.lng != null) ids.push(...put.around(await viewOf(near), Number(spot.lat), Number(spot.lng), 8000).slice(0, 5).map((x) => x.r.id));
      }
      if (fn === "maybe_same") {
        const id = Number(a.p_entity), home = homeOf(id);
        for (const s of home ? [home] : states) {
          const v = await viewOf(s), r = home ? v.shelf.byId.get(id) : ((await (await send(`${base}entities?id=eq.${id}&entity_type_id=eq.${v.shelf.head.type.id}&select=lat,lng`, { headers: init.headers })).json()) as { lat: number | null; lng: number | null }[])[0];
          if (r?.lat != null && r.lng != null) ids.push(...put.around(v, r.lat, r.lng, 25_000).slice(0, 6).map((x) => x.r.id));
        }
      }
      if (fn === "my_copy_list" && states.some((s) => s.list === String(a.p_id))) return new Response(JSON.stringify({ code: "P0001", message: "This list is too long to make your own" }), { status: 400, headers: { "content-type": "application/json" } });
      return (ids.length ? await takeOff(send, init, ids) : null) ?? await send(input, init);
    } catch (e) {
      const name = (e as Error)?.name;
      if (name === "AbortError" || name === "TimeoutError") throw e;
      failed(e);
      return new Response(JSON.stringify({ code: "shelf", message: "Part of this list is not there right now" }), { status: 503, headers: { "content-type": "application/json" } });
    }
  };
  return { between, lists };
}
