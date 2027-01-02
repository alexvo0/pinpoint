"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getIdeaList, getUser } from "@/lib/data";
import { firstTry, otherHouse } from "@/lib/address";
import { branchOut } from "@/lib/missing-words";
import { cityNamed, knownPlaces, placeCities, placesNamed } from "@/lib/known-places";
import { plain } from "@/lib/list-words";
import { EXPLORE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import { getNearSpot } from "@/lib/nearby";
import { getHeld } from "@/lib/own-lists-data";
import { countryAt, placeFields as where } from "@/lib/where";
import { cleanLog } from "@/lib/log-input";
import { FACT } from "@/lib/list-parts";
import { MAX_NAMES, ONE_KIND, smallOf, type Found, type Ideas, type KnownPlace, type MakerProfile, type ListFor, type NamedType, type NameMatch, type OwnResult, type Pick, type Place, type SameList, type Sees, type Source, type SourceThing, type VenueMatch, type VenueWords, type Visual } from "@/lib/own-lists";

// Every my_* database function checks that the list is the caller's own, so these actions only pass things on.
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const codeOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
const ERR = "That did not work. Try again.";

async function call<T>(fn: string, args: Record<string, unknown>, changes = true): Promise<OwnResult<T>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  // P0001 is a message written for people; anything else is not.
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : ERR };
  if (changes) {
    // Explore holds public lists of people too: a list that was made private must be gone at once.
    updateTag(EXPLORE);
    refresh();
  }
  return { ok: true, data: data as T };
}
const some = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const items = (picks: Pick[]) => picks.slice(0, MAX_NAMES).map((p) => ({
  ...(p.id !== undefined ? { id: String(p.id) } : { name: String(p.name), type: some(p.type, 40), ...(p.place ? where(p.place) : { address: some(p.address, 200) }) }), note: some(p.note, 200), ...(p.which === true && { which: true }),
  ...(Array.isArray(p.visits) && p.visits.length > 0 && { logs: p.visits.slice(0, 50).map(cleanLog) }),
}));

export async function makeList(input: { name: string; category: string; picks: Pick[]; sees: Sees; details: string[]; ranked: boolean;
  fields: { description: string; themes: string[] | null; icon: string | null; hue: string | null; tick_word: string | null; show_total: boolean | null; under: string | null; default_order?: string | null; guide?: boolean; numbers?: boolean } }) {
  return call<{ id: string; slug: string }>("my_new_list", {
    p_name: String(input.name), p_category: String(input.category), p_items: items(input.picks), p_public: input.sees === "public", p_details: input.details.map(String),
    p_ranked: input.ranked === true, p_fields: { ...input.fields, for_friends: input.sees === "friends" },
  });
}
/** Gives the address of the list back, because it can follow the name. */
export async function saveOwnList(id: string, fields: {
  name?: string; description?: string; default_order?: string | null; category?: string; under?: string | null; themes?: string[] | null; details?: string[]; visibility?: Sees; icon?: string | null; hue?: string | null; tick_word?: string | null; show_total?: boolean | null; guide?: boolean; numbers?: boolean;
}): Promise<OwnResult<string>> {
  return idOk(id) ? call("my_save_list", { p_id: Number(id), p_fields: fields }) : { ok: false, error: ERR };
}
/** What an address becomes and whether it is free. save: it is that from now on, and an empty one follows the name again. */
export async function listAddress(id: string, address: string, save: boolean): Promise<OwnResult<{ address: string; free: boolean }>> {
  return idOk(id) && typeof address === "string" ? call("my_list_address", { p_id: Number(id), p_address: address.slice(0, 120), p_save: save === true }, save === true) : { ok: false, error: ERR };
}
/** Turns the large photos on or off, chooses the cover, says that the maker is paid for it, or that the photos are their own. */
export async function changeVisual(id: string, change: { on?: boolean; cover?: string; paid?: boolean; mine?: true }): Promise<OwnResult<Visual>> {
  const { on, cover, paid, mine } = change;
  if (!idOk(id) || (cover !== undefined && !idOk(cover))) return { ok: false, error: ERR };
  return call("my_visual_list", { p_id: Number(id), p_change: { ...(on !== undefined && { on: on === true }), ...(cover && { cover: Number(cover) }), ...(paid !== undefined && { paid: paid === true }), ...(mine && { mine: true }) } });
}
/** Your profile as a maker: on or off, and where else people find you. An empty one goes away. */
export async function changeMaker(change: { on?: boolean; instagram?: string; website?: string }): Promise<OwnResult<MakerProfile>> {
  const { on, instagram, website } = change;
  return call("my_maker_profile", { p_change: { ...(on !== undefined && { on: on === true }), ...(instagram !== undefined && { instagram: String(instagram).slice(0, 200) }), ...(website !== undefined && { website: String(website).slice(0, 300) }) } });
}
/** The cross on the first steps on Home. */
export async function closeSteps(): Promise<OwnResult<null>> { return call("my_first_steps", { p_do: "close" }); }
/** n: how many were not on it yet. ids: what each of them became, in the same order. */
export async function addToOwnList(id: string, picks: Pick[]): Promise<OwnResult<{ n: number; ids: string[] }>> {
  return idOk(id) ? call("my_list_put", { p_list: Number(id), p_items: items(picks) }) : { ok: false, error: ERR };
}
export async function removeFromOwnList(id: string, entity: string): Promise<OwnResult<null>> {
  return idOk(id) && idOk(entity) ? call("my_list_remove", { p_list: Number(id), p_entity: Number(entity) }) : { ok: false, error: ERR };
}
/** What somebody typed is one of ours (yes), or isn't (no, and then it isn't asked again). */
export async function joinKnown(list: string, yes: string[], no: string[]): Promise<OwnResult<number>> {
  const ids = (v: unknown) => Array.isArray(v) && v.length <= 1000 && v.every(idOk);
  return idOk(list) && ids(yes) && ids(no) ? call("my_join_known", { p_list: Number(list), p_yes: yes.map(Number), p_no: no.map(Number) }) : { ok: false, error: ERR };
}
/** Puts another thing in the place of this one, with its tip and photos. Null: it stays as it was typed. */
export async function swapOnOwnList(id: string, entity: string, pick: Pick | null): Promise<OwnResult<string>> {
  return idOk(id) && idOk(entity) ? call("my_list_swap", { p_list: Number(id), p_entity: Number(entity), p_item: pick && items([pick])[0] }) : { ok: false, error: ERR };
}
const pathOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}\/\d{1,18}\/[0-9a-f-]{36}\.(webp|jpg|png)$/.test(v);
/** The file is in the bucket already: this puts it with the thing on the list. */
export async function addListPhoto(id: string, entity: string, path: string, width: number, height: number): Promise<OwnResult<number>> {
  const size = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 10_000;
  return idOk(id) && idOk(entity) && pathOk(path) && size(width) && size(height)
    ? call("my_list_photo", { p_list: Number(id), p_entity: Number(entity), p_path: path, p_width: width, p_height: height }) : { ok: false, error: ERR };
}
export async function removeListPhoto(photo: string): Promise<OwnResult<null>> {
  if (!idOk(photo)) return { ok: false, error: ERR };
  const r = await call<string | null>("my_list_photo_off", { p_id: Number(photo) });
  if (!r.ok) return r;
  if (r.data) await dropFiles([r.data]);
  return { ok: true, data: null };
}
async function dropFiles(paths: string[]) {
  const all = paths.flatMap((p) => [p, smallOf(p)]), bucket = (await createClient()).storage.from("list-photos");
  for (let i = 0; i < all.length; i += 500) await bucket.remove(all.slice(i, i + 500));
}
/** Your own photos of a thing, from your logs, to show one of them on a list. */
export async function myPhotosOf(entity: string): Promise<string[]> {
  if (!idOk(entity)) return [];
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const me = data?.claims?.sub;
  if (typeof me !== "string") return [];
  const { data: logs } = await supabase.from("logs").select("log_photos(storage_path)").eq("user_id", me).eq("entity_id", Number(entity)).limit(50);
  const paths = ((logs ?? []) as { log_photos: { storage_path: string }[] }[]).flatMap((l) => l.log_photos.map((p) => p.storage_path)).slice(0, 12);
  if (!paths.length) return [];
  const { data: urls } = await supabase.storage.from("log-photos").createSignedUrls(paths, 3600);
  return (urls ?? []).flatMap((u) => u.signedUrl || []);
}
/** Moves a thing to a place in the ranking; null takes the ranking away. */
export async function moveOnOwnList(id: string, entity: string, to: number | null): Promise<OwnResult<null>> {
  if (!idOk(id) || !idOk(entity) || (to !== null && (!Number.isInteger(to) || to < 1 || to > 5000))) return { ok: false, error: ERR };
  return call("my_list_move", { p_list: Number(id), p_entity: Number(entity), p_to: to });
}
/** Asks Pinpoint to check a public list before enough people follow it. */
export async function askCheck(id: string): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_ask_check", { p_id: Number(id) }) : { ok: false, error: ERR };
}
/** The line below a thing, on this list. Empty takes it away. */
export async function noteOnOwnList(id: string, entity: string, note: string): Promise<OwnResult<null>> {
  return idOk(id) && idOk(entity) ? call("my_list_note", { p_list: Number(id), p_entity: Number(entity), p_note: String(note) }) : { ok: false, error: ERR };
}
/** Starts a list of your own with what is on this one. */
export async function copyList(id: string): Promise<OwnResult<{ id: string; slug: string }>> {
  return idOk(id) ? call("my_copy_list", { p_id: Number(id) }) : { ok: false, error: ERR };
}
export async function listsFor(entity: string): Promise<OwnResult<ListFor[]>> {
  return idOk(entity) ? call("my_lists_for", { p_entity: Number(entity) }, false) : { ok: false, error: ERR };
}
export async function sameList(ids: string[]): Promise<OwnResult<SameList | null>> {
  return ids.every(idOk) ? call("my_same_list", { p_ids: ids.slice(0, MAX_NAMES).map(Number) }, false) : { ok: false, error: ERR };
}
/** A type of one of our lists with this name ("Ferrari cars"), or null. */
export async function typeNamed(name: string): Promise<OwnResult<NamedType | null>> {
  return typeof name === "string" ? call("type_by_name", { p_name: name.trim().slice(0, 80) }, false) : { ok: false, error: ERR };
}
/** Turns a link to your list on or off. Gives its code. */
export async function setLink(id: string, kind: "look" | "add", on: boolean): Promise<OwnResult<string | null>> {
  return idOk(id) ? call("my_set_link", { p_list: Number(id), p_kind: String(kind), p_on: on === true }) : { ok: false, error: ERR };
}
export async function removePerson(id: string, person: string): Promise<OwnResult<null>> {
  return idOk(id) && personOk(person) ? call("my_remove_person", { p_list: Number(id), p_user: person }) : { ok: false, error: ERR };
}
/** Somebody who helps with your list becomes its maker, and you leave. */
export async function giveList(id: string, person: string): Promise<OwnResult<null>> {
  return idOk(id) && personOk(person) ? call("my_give_list", { p_list: Number(id), p_user: person }) : { ok: false, error: ERR };
}
/** These stay as they are: closed but kept, two things after all, or new ones that aren't for this list. */
export async function looked(id: string, kind: "closed" | "twice" | "new", things: string[]): Promise<OwnResult<null>> {
  return idOk(id) && Array.isArray(things) && things.length <= 200 && things.every(idOk) ? call("my_looked", { p_list: Number(id), p_kind: String(kind), p_ids: things.map(Number) }) : { ok: false, error: ERR };
}
/** Joins a list through its link. Gives the address of the list. */
export async function joinShared(code: string): Promise<OwnResult<string>> {
  return codeOk(code) ? call("join_shared", { p_code: code }) : { ok: false, error: ERR };
}
const personOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
/** Asks friends to help with your list. */
export async function askFriends(id: string, usernames: string[]): Promise<OwnResult<number>> {
  return idOk(id) && Array.isArray(usernames) ? call("my_ask_friends", { p_list: Number(id), p_usernames: usernames.slice(0, 50).map(String) }) : { ok: false, error: ERR };
}
/** Everybody on it sees who ticked what, and may change things. */
export async function doTogether(id: string, on: boolean): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_do_together", { p_list: Number(id), p_on: on === true }) : { ok: false, error: ERR };
}
/** Whether the others on such a list see what you tick there. */
export async function showTicks(id: string, on: boolean): Promise<{ ok: boolean }> {
  if (!idOk(id)) return { ok: false };
  const supabase = await createClient(), me = (await supabase.auth.getClaims()).data?.claims?.sub;
  if (typeof me !== "string") redirect("/login");
  const { error } = await supabase.from("user_list_settings").upsert({ user_id: me, list_id: Number(id), ticks_shown: on === true, updated_at: new Date().toISOString() }, { onConflict: "user_id,list_id" });
  if (!error) refresh();
  return { ok: !error };
}
/** What somebody on your list may do: change things, or only suggest. */
export async function personMay(id: string, person: string, change: boolean): Promise<OwnResult<null>> {
  return idOk(id) && personOk(person) ? call("my_person_may", { p_list: Number(id), p_user: person, p_change: change === true }) : { ok: false, error: ERR };
}
/** An idea for a list of somebody else. Gives how many are new. */
export async function suggestOn(id: string, kind: "add" | "off" | "tip", picks: Pick[]): Promise<OwnResult<number>> {
  return idOk(id) ? call("my_suggest_on", { p_list: Number(id), p_kind: String(kind), p_items: items(picks) }) : { ok: false, error: ERR };
}
export async function dropIdea(id: string): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_drop_idea", { p_id: Number(id) }) : { ok: false, error: ERR };
}
export async function settleIdea(id: string, yes: boolean): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_settle_idea", { p_id: Number(id), p_yes: yes === true }) : { ok: false, error: ERR };
}
/** Undoes what somebody else changed on your list. */
export async function putBack(id: string): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_put_back", { p_id: Number(id) }) : { ok: false, error: ERR };
}
export async function settleSuggestion(id: string, used: boolean): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_settle_suggestion", { p_id: Number(id), p_used: used === true }) : { ok: false, error: ERR };
}
export async function removeOwnList(id: string): Promise<OwnResult<null>> {
  if (!idOk(id)) return { ok: false, error: ERR };
  // Its photos go with it, and the database can't remove files.
  const paths: string[] = [], supabase = await createClient();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("list_photos").select("storage_path").eq("list_id", Number(id)).order("id").range(from, from + 999);
    if (error) return { ok: false, error: ERR };
    paths.push(...data.map((p) => p.storage_path as string));
    if (data.length < 1000) break;
  }
  const r = await call<null>("my_delete_list", { p_id: Number(id) });
  if (r.ok && paths.length) await dropFiles(paths);
  return r;
}
/** Deletes your list after a swipe, only while nobody else has it. `held`: somebody follows it by now, so it stayed. */
export async function removeUnheld(id: string): Promise<{ ok: boolean; held?: boolean }> {
  if (!idOk(id)) return { ok: false };
  const held = await getHeld(id);
  if (!held) return { ok: false };
  return held.followers || held.helpers ? { ok: false, held: true } : { ok: (await removeOwnList(id)).ok };
}
export async function saveOwnThing(id: string, fields: { name: string; countries: string[]; place?: Place }): Promise<OwnResult<null>> {
  if (!idOk(id)) return { ok: false, error: ERR };
  const at = fields.place && where(fields.place);
  return call("my_save_thing", { p_id: Number(id), p_fields: { name: String(fields.name), countries: fields.countries.map(String),
    ...(at && { place: [at.lat, at.lng], "a.address": at.address ?? null, "a.city": at.city ?? null, "a.osm": at.osm ?? null }) } });
}
/** Where the things of a list are, to check: `city` as somebody chose it, else the one in the name of the list, else the one they are in. */
export async function findAddresses(names: string[], list: string, city: string | null): Promise<OwnResult<{ city: string | null; cities: string[]; found: (KnownPlace | null)[] }>> {
  if (!Array.isArray(names) || !names.every((n) => typeof n === "string") || typeof list !== "string" || (city !== null && typeof city !== "string")) return { ok: false, error: ERR };
  if (!(await getUser())) return { ok: false, error: "Sign in again." };
  const all = names.slice(0, 100).map((n) => n.slice(0, 200)), none = all.map(() => null);
  try {
    const cities = await placeCities(), named = city ?? (await cityNamed(list.slice(0, 120)))?.name ?? (await getNearSpot().catch(() => null))?.name ?? null;
    const at = cities.find((c) => plain(c) === plain(named ?? "")) ?? null;
    return { ok: true, data: { city: at, cities, found: (at && (await placesNamed(all, at))) || none } };
  } catch (e) { console.error(e); return { ok: false, error: "The addresses don\u2019t load right now. Try again in a moment." }; }
}
/** Lines of a spreadsheet, with when they did it and how many stars. The same line twice changes nothing. */
export async function bringIn(id: string, picks: Pick[]): Promise<OwnResult<{ n: number; ids: string[] }>> {
  return idOk(id) && Array.isArray(picks) ? call("my_bring_in", { p_list: Number(id), p_items: items(picks) }) : { ok: false, error: ERR };
}
/** What the theatres and stadiums of a file can be of ours. Looking for names that come close is work, so a few at a time; what fails stays words. */
export async function matchVenues(all: VenueWords[]): Promise<VenueMatch[]> {
  if (!Array.isArray(all)) return [];
  const rows = all.slice(0, MAX_NAMES).map((v) => ({ name: String(v?.name ?? ""), ...(v?.city && { city: String(v.city) }) })), out: VenueMatch[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const got = await Promise.all([0, 25, 50, 75].map((n) => rows.slice(i + n, i + n + 25)).filter((p) => p.length).map((p) => call<VenueMatch[]>("my_match_venues", { p_rows: p }, false)));
    out.push(...got.flatMap((g) => (g.ok ? g.data : [])));
  }
  return out;
}
/** Gives things you added their place, many at once. */
export async function saveAddresses(list: string, items: { id: string; place: Place }[]): Promise<OwnResult<number>> {
  if (!idOk(list) || !Array.isArray(items) || items.length > 100 || !items.every((x) => idOk(x?.id) && x.place)) return { ok: false, error: ERR };
  return call("my_place_things", { p_list: Number(list), p_items: items.map((x) => ({ id: x.id, ...where(x.place) })) });
}

const lands = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const LANDS = Array.from({ length: 676 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))).flatMap((code) => { const name = lands.of(code); return name ? [[code, ` ${plain(name)} `]] : []; });
/** The country a list is about, when its name says so: "Castles in Scotland" does not, "Museums in Amsterdam" does. */
async function countryIn(list: string): Promise<string | null> {
  if (!list.trim()) return null;
  const words = ` ${plain(list)} `, land = LANDS.find(([, name]) => words.includes(name));
  if (land) return land[0];
  const city = await cityNamed(list).catch(() => null);
  return city && countryAt(city.lat, city.lng);
}
/** Looks pasted names up, a hundred at a time. `list`: the name of the list they are for. */
export async function matchNames(names: string[], list = "", /** What they typed themselves before doesn't count. */ ours = false): Promise<OwnResult<{ rows: NameMatch[]; country: string | null }>> {
  const all = names.slice(0, MAX_NAMES).map(String);
  const parts = Array.from({ length: Math.ceil(all.length / 100) }, (_, i) => all.slice(i * 100, i * 100 + 100));
  const [country, ...got] = await Promise.all([countryIn(String(list).slice(0, 120)), ...parts.map((p) => call<NameMatch[]>(ours === true ? "my_match_ours" : "my_match", { p_names: p }, false))]);
  const bad = got.find((g) => !g.ok);
  return bad && !bad.ok ? bad : { ok: true, data: { rows: got.flatMap((g) => (g.ok ? g.data : [])), country } };
}

/** Things on one list, or a part of it, to pick a list of your own from: what you ticked first. `all`: as many as fit in one go. */
export async function thingsOn(from: Source, q: string, all = false): Promise<OwnResult<{ found: number; rows: SourceThing[] }>> {
  const list = from?.list, part = from?.part?.id ?? null, fact = from?.fact ?? null;
  if (!idOk(list) || (part !== null && !idOk(part)) || (fact !== null && !FACT.test(String(fact))) || typeof q !== "string") return { ok: false, error: ERR };
  type Row = { id: string; name: string; type: string; street?: string | null; country: string | null; place?: string | null; done: boolean };
  const r = await call<{ matched: number; rows: Row[] } | null>("my_list_page", {
    p_list_id: Number(list), p_part: part === null ? null : Number(part), p_filter: "all", p_sort: "logged", p_q: q.trim().slice(0, 80) || null, p_limit: all === true ? MAX_NAMES : 40, p_offset: 0, ...(fact && { p_fact: fact }),
  }, false);
  if (!r.ok) return r;
  if (!r.data) return { ok: false, error: ERR };
  return { ok: true, data: { found: r.data.matched, rows: r.data.rows.map((x) => ({
    id: String(x.id), name: branchOut(x.type, x.name, x.street), type: x.type, country: x.country, place: x.place ?? null, done: x.done })) } };
}

/** What a list with this name could have on it: things of the list of ours that fits it best, else places in the city it names. */
export async function ideasFor(name: string): Promise<OwnResult<Ideas>> {
  const none = { ok: true as const, data: { from: null, ideas: [] } }, term = String(name).trim().slice(0, 120);
  if (term.length < 4) return none;
  const city = await cityNamed(term).catch(() => null);
  const list = await getIdeaList(term, city?.name ?? null).catch(() => null);
  if (list) {
    const r = await thingsOn({ list: list.id, slug: list.slug, name: list.name, part: null, fact: null, some: true }, "");
    if (r.ok && r.data.rows.length) return { ok: true, data: { from: list.name, ideas: r.data.rows.map(({ done, place, ...pick }) => ({ pick, line: done ? "You ticked this" : place !== city?.name ? place : null })) } };
  }
  if (!city) return none;
  // In the Netherlands a "coffeeshop" sells something else than coffee.
  const places = (await knownPlaces(term, "", null).catch(() => [])).filter((p) => /coffeeshop/i.test(term) || !/coffeeshop|^the bulldog/i.test(p.name));
  return { ok: true, data: { from: null, ideas: places.map(({ kind, line, ...pick }) => ({ pick, line, kind })) } };
}

/** Things by name while you type: what search finds, and what you added yourself. Without any of those, names that come close. */
export async function findThings(q: string, /** The list it is for, and what is on it: they say where and what to look for first. */ list = "", kind: string | null = null): Promise<OwnResult<Found[]>> {
  const term = String(q).trim().slice(0, 80);
  if (term.length < 2) return { ok: true, data: [] };
  const [hits, own, city] = await Promise.all([
    call<Found[]>("search_things", { p_q: term, p_limit: 24 }, false).then(async (r) => {
      if (!r.ok || r.data.length) return r;
      const again = await firstTry(term, async (q) => { const next = await call<Found[]>("search_things", { p_q: q, p_limit: 24 }, false), hits = next.ok ? next.data.filter((h) => !otherHouse(q, h.name)) : []; return hits.length ? { ok: true as const, data: hits } : null; });
      return again?.got ?? r;
    }),
    call<NameMatch[]>("my_match", { p_names: [term] }, false),
    list ? cityNamed(String(list).slice(0, 120)).catch(() => null) : null,
  ]);
  if (!hits.ok) return hits;
  const more = own.ok ? own.data.flatMap((m) => m.exact ?? m.like ?? []) : [];
  const seen = new Set<string>(), exact = own.ok ? own.data.flatMap((m) => m.exact ?? []) : [], sure = new Set(exact.map((h) => h.id));
  let things = [...exact, ...hits.data, ...more];
  // Nothing has these words: perhaps a typing mistake.
  if (!things.length) {
    const close = await call<Found[]>("search_close", { p_q: term, p_limit: 5 }, false);
    if (close.ok) things = close.data;
  }
  // What has these words in its own name comes first, then what fits the list: the same kind of thing, in the country of its city.
  // Something found by another name only, somewhere else, says little: it is left out when there is better.
  const words = plain(term).split(" "), here = city && countryAt(city.lat, city.lng);
  const named = (h: Found) => { const n = ` ${plain(h.name)}`; return words.every((w) => n.includes(` ${w}`)); };
  const fits = (h: Found) => (kind && kind !== "other" && h.type === kind ? 2 : 0) + (here && h.country === here ? 1 : 0);
  const found = things.filter((h) => !seen.has(h.id) && seen.add(h.id)).map((h) => ({ h, score: (sure.has(h.id) || named(h) ? 4 : 0) + fits(h) }));
  const good = found.some((x) => x.score >= 4) || (!!city && found.some((x) => x.score > 0));
  const only = kind && ONE_KIND.has(kind) && found.some((x) => x.h.type === kind);
  const best = found.filter((x) => !only || x.h.type === kind || sure.has(x.h.id)).filter((x) => x.score > 0 || !(good || city)).sort((a, b) => b.score - a.score).map((x) => x.h);
  return { ok: true, data: best.slice(0, 14).map(({ id, name, type, country }) => ({ id, name, type, country: country ?? null, ...(here && country && country !== here && !sure.has(id) && { far: true }) })) };
}
