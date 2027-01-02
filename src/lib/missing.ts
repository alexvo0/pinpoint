import "server-only";
import { firstTry, otherHouse } from "@/lib/address";
import { askedOfFestival, askedOn, type Asked } from "@/lib/answers";
import { sharedAnswers } from "@/lib/shared";
import { knownPlaces } from "@/lib/known-places";
import { branchName, byItsName, chainOf, isBranch, noStreet, type Close, type Missing } from "@/lib/missing-words";
import type { FoundPlace } from "@/lib/places";
import { getNearSpot } from "@/lib/nearby";
import { plainWords } from "@/lib/place-files";
import { createClient } from "@/lib/supabase/server";

type Row = [id: string, street: string, city: string | null, country: string, lat: number, lng: number];
type Search = { row: Row; words: string };

/** What the import of McDonald's was not sure enough of (`leftOut()` in scripts/import). Opened with the first search that needs it. */
let branches: Promise<Search[]> | null = null;
const leftOut = () => (branches ??= import("@/lib/left-out/mcdonalds.json").then((m) => (m.default as unknown as Row[]).map((row) => ({ row, words: ` ${plainWords(`${row[1]} ${row[2] ?? ""}`)} ` }))));

type Resort = [id: string, name: string, country: string, lat: number, lng: number];
/** Ski areas and the villages within ten kilometres of one (Wikidata), best known first, without what the list has. The map alone knows eight Kirchbergs, and not one with lifts among the first. */
let resorts: Promise<{ row: Resort; words: string }[]> | null = null;
const skiing = () => (resorts ??= import("@/lib/left-out/ski-resorts.json").then((m) => (m.default as unknown as Resort[]).map((row) => ({ row, words: ` ${plainWords(row[1])} ` }))));

type Animal = [qid: string, name: string, latin: string, dutch: string, /** Which of `groups` it is in, by number. */ groups: number[]];
/** Living species with an English name (Wikidata, `animals-left.mts` in scripts/import/waiting), best known first. What the list has is taken out per search. */
let animals: Promise<{ groups: string[]; all: { row: Animal; words: string }[] }> | null = null;
const species = () => (animals ??= import("@/lib/left-out/animals.json").then((m) => {
  const file = m.default as unknown as { groups: string[]; animals: Animal[] };
  return { groups: file.groups, all: file.animals.map((row) => ({ row, words: ` ${row.slice(1, 4).map((w) => plainWords(w as string)).join(" ")} ` })) };
}));
export async function animalOf(qid: string): Promise<{ qid: string; name: string; latin: string; groups: string[] } | null> {
  const { groups, all } = await species(), row = all.find((a) => a.row[0] === qid)?.row;
  return row ? { qid, name: row[1], latin: row[2], groups: row[4].map((i) => groups[i]) } : null;
}

/** Which of the places in our own files belong on a list, by its kind. */
const KIND: Record<string, RegExp> = {
  museum: /museum|gallery/, castle: /castle|palace|fort/, cathedral: /cathedral|church/, zoo: /zoo|aquarium/, theme_park: /theme park|amusement/, karting_track: /kart/, race_track: /race|motorsport|speedway/,
  stadium: /stadium|arena|venue|theat|music|concert|opera|hall|club/, national_park: /park/, airport: /airport/, station: /station/,
};
/** A ground for a sport is no theatre, and a racecourse no arena. */
const fitsIn = (kind: string, under: string | null) => (kind !== "stadium" || !under || ["artist", "theatre", "musical", "clubbing"].includes(under) ? KIND[kind] : under === "horse_racing" ? /race|hippodrome/ : /stadium|arena|sport/);
const apart = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_000, (a.lng - b.lng) * 111_000 * Math.cos((a.lat * Math.PI) / 180));

type ListKind = { kind: string; slug: string; under: string | null; named: boolean; /** The list has the branches of one. */ chain: ReturnType<typeof chainOf> };
/** What it is a list of, and its own category when it has one: a stadium for horse racing. */
export async function listOf(list: string): Promise<ListKind | null> {
  const { data } = await (await createClient()).from("lists").select("slug,takes_missing,yours_first,is_official,own:entity_types!lists_category_id_fkey(key),catalogues(entity_types(key,primitive))").eq("id", list).maybeSingle();
  const l = data as unknown as { slug: string; takes_missing: boolean; yours_first: boolean; is_official: boolean; own: { key: string } | null; catalogues: { entity_types: { key: string; primitive: string } | null } | null } | null;
  const type = l?.catalogues?.entity_types, named = byItsName(type?.primitive), kind = l && type && l.is_official && (l.takes_missing || (named && l.yours_first)) && type.key;
  return kind ? { kind, slug: l.slug, under: l.own?.key ?? null, named, chain: chainOf(kind, l.slug) } : null;
}
/** The kind of a list where missing things can be added, or null. */
export const kindOf = async (list: string): Promise<string | null> => (await listOf(list))?.kind ?? null;

export const NEAR_ENOUGH = 150;
/** Within how many metres it is the same thing: a resort is a whole village, a museum a building. */
export const sameWithin = (kind: string) => (kind === "ski_resort" ? 1500 : isBranch(kind) ? NEAR_ENOUGH : 60);
/** Within how many metres it may be the same thing, which is asked before somebody adds their own: a walk or a climb has no address. */
export const askWithin = (kind: string) => (noStreet(kind) ? 1500 : NEAR_ENOUGH);
/** Whether our own source has a branch at this spot too, though we left it out. */
export async function sourceHas(chain: ListKind["chain"], at: { lat: number; lng: number }): Promise<boolean> {
  return chain?.list === "mcdonalds" && (await leftOut()).some(({ row }) => apart({ lat: row[4], lng: row[5] }, at) < NEAR_ENOUGH);
}

const FEW = 5;
/** Species with these words that the list doesn't have. */
async function speciesFor(db: Awaited<ReturnType<typeof createClient>>, list: string, q: string): Promise<Missing[]> {
  const words = plainWords(q).split(" ").filter(Boolean);
  // The best known come first and are on the list already, so more are asked about than are shown. Birds stand in front in the file, so what begins with the words goes before them.
  const found = (await species()).all.filter((b) => words.every((w) => b.words.includes(` ${w}`))), begins = ` ${words.join(" ")}`;
  const hits = [...found.filter((b) => b.words.startsWith(begins)), ...found.filter((b) => !b.words.startsWith(begins))].slice(0, 60).map((b) => b.row);
  if (!hits.length) return [];
  const { data, error } = await db.from("entities").select("natural_key,list_members!inner(list_id)").eq("source", "wikidata").in("natural_key", hits.map((h) => h[0])).eq("list_members.list_id", Number(list)).eq("list_members.excluded", false);
  if (error) return [];
  const there = new Set(data.map((e) => e.natural_key as string));
  return hits.filter((h) => !there.has(h[0])).slice(0, FEW).map(([qid, name, latin]) => ({ key: qid, name, line: latin, place: null, how: "source" }));
}

async function found({ kind, under, chain }: ListKind, q: string, near: { name: string; lat: number; lng: number } | null): Promise<Missing[]> {
  if (kind === "ski_resort") {
    const words = plainWords(q).split(" ").filter((w) => w && !/^(ski|resort|area)$/.test(w)), land = new Intl.DisplayNames("en", { type: "region" });
    if (words.join("").length < 3) return [];
    return (await skiing()).filter((r) => words.every((w) => r.words.includes(` ${w}`))).slice(0, 5)
      .map(({ row: [key, name, country, lat, lng] }) => ({ key, name, line: land.of(country) ?? "", place: { lat, lng, country }, how: "source" }));
  }
  // Only for McDonald's do we keep what its source was not sure of.
  if (isBranch(kind) && chain?.list !== "mcdonalds") return [];
  if (!chain) {
    const fits = fitsIn(kind, under);
    return fits ? (await knownPlaces(q, "", near)).filter((p) => fits.test(p.kind)).slice(0, 5).map((p) => ({ key: `${p.name} ${p.place.lat} ${p.place.lng}`, name: p.name, line: p.line, place: p.place, how: "source" })) : [];
  }
  const words = plainWords(q.replace(chain.words, " ")).split(" ").filter(Boolean);
  if (words.join("").length < 3) return [];
  const hits = (await leftOut()).filter((r) => words.every((w) => r.words.includes(` ${w}`)));
  if (near) hits.sort((a, b) => apart({ lat: a.row[4], lng: a.row[5] }, near) - apart({ lat: b.row[4], lng: b.row[5] }, near));
  return hits.slice(0, 5).map(({ row: [id, street, city, country, lat, lng] }) => ({ key: id, name: street, line: city ?? "", place: { lat, lng, country, address: street, ...(city && { city }), overture: id }, how: "source" }));
}

/** What we know of with these words that is not on the list. Null where nothing can be added, or signed out. */
export async function missingFor(list: string, q: string): Promise<{ missing: Missing[]; named?: boolean; asks: Asked[]; around: { lat: number; lng: number } | null } | null> {
  if (q.length < 3) return null;
  const db = await createClient();
  const [of, { data: claims }] = await Promise.all([listOf(list), db.auth.getClaims()]), kind = of?.kind;
  if (!of || !kind || !claims?.claims?.sub) return null;
  const every = askedOn(await sharedAnswers().catch(() => ({})), kind, of.under), asks = kind === "festival" ? askedOfFestival(every, of.slug) : every;
  if (of.named) return { asks, missing: kind === "animal" ? await speciesFor(db, list, q).catch(() => []) : [], named: true, around: null };
  const near = await getNearSpot().catch(() => null), look = (words: string) => found(of, words, near).catch(() => []);
  let all = await look(q);
  // Our own files of a chain know its streets, as short as the list does: an address as a map gives it has more words.
  if (!all.length && of.chain) all = (await firstTry(q, async (x) => { const got = (await look(x)).filter((m) => !otherHouse(x, m.name)); return got.length ? got : null; }))?.got ?? [];
  // The list may have it by now, from somebody or from a later import.
  // One question for all of them: this goes with every search.
  const { data, error } = all.length ? await db.rpc("list_has_close", { p_list: Number(list), p_lats: all.map((m) => m.place!.lat), p_lngs: all.map((m) => m.place!.lng), p_metres: sameWithin(kind) }) : { data: [], error: null };
  // Without an answer nothing is offered, or it could come in twice.
  const there = new Set((data ?? []) as number[]);
  return { asks, missing: error ? [] : all.filter((_, i) => !there.has(i + 1)), around: near && { lat: near.lat, lng: near.lng } };
}

type Near = { id: number; name: string; type: string; attributes: Record<string, unknown>; metres: number };
/** What a list has around a spot. */
export async function closeTo(list: string, lat: number, lng: number, metres: number): Promise<Close[]> {
  const { data } = await (await createClient()).rpc("list_close_by", { p_list: Number(list), p_lat: lat, p_lng: lng, p_metres: metres });
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return ((data ?? []) as Near[]).map((n) => ({ id: String(n.id), name: branchName(n.type, n.name, text(n.attributes.known) ?? text(n.attributes.address)), line: text(n.attributes.city), metres: n.metres }));
}

/** What the map found, as it can go on this list: with ours beside it when the list has it after all. */
export async function asMissing(list: string, { kind, chain }: ListKind, found: FoundPlace[]): Promise<Missing[]> {
  // "McDonald's" and a street also finds the street itself, which is no McDonald's.
  const city = kind === "city", right = found.filter((p) => (city ? p.town : !chain || p.name.search(chain.words) >= 0)).slice(0, 6);
  // One question for all of them; what is there is only looked up for those it has.
  const { data } = right.length && !city ? await (await createClient()).rpc("list_has_close", { p_list: Number(list), p_lats: right.map((p) => p.place.lat), p_lngs: right.map((p) => p.place.lng), p_metres: sameWithin(kind) }) : { data: null };
  const there = data as number[] | null;
  return Promise.all(right.map(async (p, i): Promise<Missing> => {
    // The middle of a city is a few streets further on another map, so there the name says it.
    const near = there && !there.includes(i + 1) ? [] : await closeTo(list, p.place.lat, p.place.lng, city ? 8000 : sameWithin(kind)), have = city ? near.find((n) => plainWords(n.name) === plainWords(p.name) || n.metres < 1000) : near[0];
    return { key: `${p.name} ${p.place.lat} ${p.place.lng}`, name: chain ? p.place.address ?? p.line : p.name, line: chain ? p.place.city ?? p.line : p.line, place: p.place, how: "map", have: have ? { id: have.id, name: have.name } : null };
  }));
}
