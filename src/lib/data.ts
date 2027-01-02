import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { around, listMap, longMap, placeMap, pointOf, pointsMap, type MapData } from "@/lib/geo";
import { filedLists } from "@/lib/shelf";
import { tickPoints, type OwnPoint, type Points } from "@/lib/points";
import { APP_NAME } from "@/lib/site";
import { countsFor, inOrder, type Reach } from "@/lib/counts-for";
import { NOTHING_SAID, sayer, type SaidRows } from "@/lib/said";
import { currencyOf, priceOf, type Price } from "@/lib/currency";
import { closedText } from "@/lib/closed";
import { aboutFor, lineFor, wentInTime, withPast, type ThingPast } from "@/lib/about";
import type { Asked } from "@/lib/answers";
import { missingFor } from "@/lib/missing";
import { firstTry, otherHouse } from "@/lib/address";
import { branchCalled, branchName, byItsName, chainOf, isBranch, wordsFor } from "@/lib/missing-words";
import type { Missing } from "@/lib/missing-words";
import { photoUrl } from "@/lib/images";
import type { ListIdea, Together } from "@/lib/own-lists";
import { readMoments, type Moment } from "@/lib/log-lines";
import {
  EXPLORE_COLS, readExplore, readFields, readListBase, readPart, shared, sharedExplore, sharedFields, sharedListBase, sharedLongBasics, sharedNameCounts, readNameCounts, readSaid, sharedSaid,
  sharedPart, sharedRpc, type SharedFn, type ExploreBase, type ExploreRec, type FieldBase, type FieldSwitch, type Basics, type ListBase, NO_LISTS,
} from "@/lib/shared";
import { close as comesClose, fold, plain as plainWords, findLists, indexLists } from "@/lib/list-words";
import { orderLists, partsShown, prepare, SUBJECTS } from "@/lib/search-order";
import { readChoices, uniqueChoices, withAlso, type AddedChoice, type Choice } from "@/lib/choices";
import { scopesOf, withFlags, type Scope } from "@/lib/countries";
import { FACT, PART_MIN, canFollowPart, followedName, insideName, inWords, listHref, partItems, typeItems, type FactParts, type InsideList, type OnScreen, type PartChoices, type PartCount, type PartRef, type TopList } from "@/lib/list-parts";
import { asCategory, countWord, onlyLists, type ListLook } from "@/lib/categories";
import { manyOf, sportIn, sportOf } from "@/lib/runs";
import { askRun, askSaw, readSaw, TOOK_PART, usesText, venueLook, WATCHED } from "@/lib/venues";
import type { OutOf } from "@/lib/rating";
import type { Known } from "@/lib/own-lists";
import { listFacts, type Fact, type RawFacts, type ThingRef } from "@/lib/list-facts";
import { placeOf } from "@/lib/place-line";
import { REAL_FOLLOWERS, popularOrder } from "@/lib/popular";
import { getNearCity, getNearSpot, listsNear, type NearList } from "@/lib/nearby";
import type { HomeLayout, HomeTheme } from "@/lib/home-themes";
import type { MergeOffer } from "@/lib/merge-plan";
import { wayOptions, type Way } from "@/lib/ways";
import { askTimes } from "@/lib/times";
import { SHORT_UP_TO, TOTAL_UP_TO, doneText, isFinished, isNearly, showsTotal, type TotalRule } from "@/lib/total";
import type { KeptBadge } from "@/lib/finished";
import { spelled } from "@/lib/short-names";
import { MARK_COLS, markOf, webUrl, type MakerFacts, type Mark } from "@/lib/list-mark";

// bigint ids go to the client as strings.
const s = (v: unknown) => (v == null ? "" : String(v));

export type ListSummary = {
  id: string; name: string; slug: string; categoryKey: string | null; look: ListLook;
  done: number; total: number; followed: boolean; mark: Mark | null;
  /** Everything of a kind: its size is never shown. */ catalogue: boolean;
  /** The word beside the count, when it isn’t the one of the category: what you track, or what its maker chose. */ word: string | null; way: Way | null; /** When its counts show a total. */ rule: TotalRule;
};
/** A list you follow, with a few of its parts as smaller lines below it. */
export type FollowedList = ListSummary & { lines: PartCount[]; parts: PartRef[] | null; /** Everybody can see it: not a private list of yours. */ open?: boolean };
export type ListRow = {
  entityId: string; name: string; slug: string; rank: number | null; ordinal: number | null;
  categoryKey: string; done: boolean; logged: boolean; wished: boolean;
  rating: number | null; year: number | null; country: string | null; via: Via | null;
  /** What it says of the short lists it is on, in place of where it is: "Monument, WorldTour". */ said?: string;
  /** City, else country; and the year you logged it. */
  place: string | null; loggedYear: number | null;
  /** What the sign says, when the name is the one people from elsewhere know: "Arlanda Flygplats". */ local?: string | null;
  /** "Closed November 2026", when it is. */ closed?: string | null; /** It stands at the bottom, under "Closed, doesn't count". */ shut?: boolean;
  /** How far it is, when the phone said where it is and the nearest come first. */ metres?: number | null;
  /** Why it is on the list, by its maker. */ note: string | null;
  /** After where it is: "New in 2027", "Had a star". */ extra?: string;
  /** Your logs of it, when they say where or who: the concerts of an artist. Newest first. */ moments?: Moment[];
};
/** What every row of a list has in common, and per thing what it is and its area: list_same_place(). */
export type SamePlace = { city: string | null; country: string | null; things: Record<string, [what: string | null, area: string | null]> };
/** Why a thing without its own log is ticked: your newest log inside it, and how many there are. */
export type Via = { name: string; n: number };

type ListRec = MakerFacts & ListLook & { tick_word: string | null; id: number; name: string; slug: string; show_total: boolean | null; /** Only a badge: never offered to follow. */ quiet?: boolean; catalogues: { entity_types: { key: string } | null } | null };
const LIST_COLS = `id,name,slug,icon,hue,tick_word,show_total,quiet,${MARK_COLS},catalogues(entity_types(key))` as const;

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

export type MyProfile = { username: string; display_name: string; bio: string | null; show_lists: boolean; /** Off: only friends open their page, and nobody finds them by name. */ profile_public: boolean; avatar_url: string | null; rating_out_of: number };

/** Your own profile row, once per request, or null when signed out. Every page needs something from it. */
export const getMyProfile = cache(async (): Promise<MyProfile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("username,display_name,bio,show_lists,profile_public,avatar_url,rating_out_of").eq("id", user.id).maybeSingle();
  return data as MyProfile | null;
});

/** How the person who looks wants ratings: in stars, or out of 10. Stars when signed out or when it can't be read. */
export const getRatingOutOf = async (): Promise<OutOf> => ((await getMyProfile())?.rating_out_of === 10 ? 10 : 5);

async function progressFor(ids: number[]) {
  if (!ids.length) return new Map<string, { done: number; total: number }>();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_lists_progress_in_parts", { p_list_ids: ids });
  return new Map(((data ?? []) as { list_id: number; done: number; total: number }[])
    .map((r) => [s(r.list_id), { done: r.done, total: r.total }]));
}

/** What you track on the lists you follow, by list id: only where it isn’t the ordinary tick. */
type Ways = Map<number, Way>;
const waysOf = (follows: unknown): Ways => new Map(((follows ?? []) as { list_id: number; way: Way | null }[]).flatMap((f) => (f.way ? [[f.list_id, f.way] as const] : [])));

/** What somebody chose per list: a total or not, that they don't want to be asked to follow it, and that nobody else sees it. One question per request for all. */
const getChoices = cache(async () => {
  const user = await getUser();
  const { data } = user ? await (await createClient()).from("user_list_settings").select("list_id,show_total,no_follow_ask,progress_hidden").eq("user_id", user.id).or("show_total.not.is.null,no_follow_ask.is.true,progress_hidden.is.true") : { data: null };
  return (data ?? []) as { list_id: number; show_total: boolean | null; no_follow_ask: boolean | null; progress_hidden: boolean }[];
});
const isHidden = async (id: number) => (await getChoices()).some((r) => r.list_id === id && r.progress_hidden);
const getSaidNo = async () => new Set((await getChoices()).flatMap((r) => (r.no_follow_ask ? [r.list_id] : [])));

/** Says of a list when its counts show a total, with what the person who looks chose for it. Once per request. */
export const getTotalRules = cache(async (): Promise<(l: { id: number; show_total: boolean | null; owner_id: string | null; yours_first?: boolean }) => TotalRule> => {
  const [user, choices] = await Promise.all([getUser(), getChoices()]);
  const mine = new Map(choices.map((r) => [r.list_id, r.show_total]));
  // A catalogue is what you did, and never something to finish.
  return (l) => ({ list: l.show_total ?? (l.yours_first ? false : null), mine: mine.get(l.id) ?? null, made: !!user && l.owner_id === user.id });
});

function summarise(recs: ListRec[], prog: Map<string, { done: number; total: number }>, followed: Set<string>, ruleOf: Awaited<ReturnType<typeof getTotalRules>>, ways: Ways = new Map()): ListSummary[] {
  return recs.map((l) => ({
    id: s(l.id), name: l.name, slug: l.slug,
    categoryKey: l.catalogues?.entity_types?.key ?? null, look: { icon: l.icon, hue: l.hue },
    done: prog.get(s(l.id))?.done ?? 0, total: prog.get(s(l.id))?.total ?? 0,
    followed: followed.has(s(l.id)), catalogue: l.yours_first, mark: markOf(l), way: ways.get(l.id) ?? null, word: ways.get(l.id) ?? l.tick_word, rule: ruleOf(l),
  }));
}

/** The lines below your lists: parts you added, and the places where you ticked most. By list id. */
type LineRow = { list_id: number; part_id: number; name: string; code: string | null; done: number; total: number; fact: string | null; own: string | null };
/** Null when nobody asked: a list without parts, such as films or the sights of one city. */
function linesOf(rows: LineRow[] | null): Map<string, PartCount[]> {
  const out = new Map<string, PartCount[]>();
  for (const r of rows ?? []) {
    const line = { id: s(r.part_id), name: r.name, code: r.code, done: r.done, total: r.total, fact: r.fact, own: r.own };
    out.set(s(r.list_id), [...(out.get(s(r.list_id)) ?? []), line]);
  }
  return out;
}

/** A part somebody chose to follow, or to see below a list. */
type ChosenRow = Omit<LineRow, "done" | "total">;
export type Count = { done: number; total: number; /** Finished once, see Counted. */ holds?: boolean; year?: number | null; /** That it is finished was written down: its pop-up has been. */ settled?: boolean };
export type Counts = Map<string, Count>;
/** folded: the parts below it are hidden on Home. onHome: off means it stands under Other lists at the bottom. themes: ids. */
export type HomeList = Omit<FollowedList, "done" | "total" | "lines" | "parts"> & { folded: boolean; onHome: boolean; themes: number[]; /** What swiping it away on Home does: it is yours, or somebody else's that you wouldn't get back as it was. */ away: "unfollow" | "delete" | Leaves; /** Only these parts of it are followed; null when it is the whole list. */ parts: PartRef[] | null; /** Its own category (Rugby), or the one its things show under (McDonald's under Restaurants). */ category: string | null };
/** Why leaving asks first: no way back at all, only by the link, or you no longer help with it. */
export type Leaves = "gone" | "link" | "help";
/** By list id. */
export type HomeNumbers = { counts: Counts; lines: Map<string, PartCount[]>; /** What a list with lines below it says of itself. */ scopes: Map<string, Scope> };
/** The lists you follow, also those under Other lists, and the themes. The names don't wait for the numbers: those come together, as soon as they are counted.
 *  countsOnly: for the profile, without what only Home shows (the lines below a list, themes, what is folded). */
export async function getHomeLists(countsOnly = false): Promise<{ lists: HomeList[]; themes: HomeTheme[]; layout: HomeLayout; numbers: Promise<HomeNumbers> }> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return { lists: [], themes: [], layout: { themes: null, open: [] }, numbers: Promise.resolve({ counts: new Map(), lines: new Map(), scopes: new Map() }) };
  type Numbers = { counts: (Count & { list_id: number })[]; lines: LineRow[] };
  const asked = countsOnly ? supabase.rpc("my_followed_progress").then(({ data }) => ({ counts: data ?? [], lines: [] }) as Numbers) : supabase.rpc("my_home_numbers").then(({ data }) => (data ?? { counts: [], lines: [] }) as Numbers);
  const numbers = Promise.resolve(asked).then(async (n) => {
    const counts = new Map(n.counts.map((r) => [s(r.list_id), { done: r.done, total: r.total, holds: r.holds, year: r.year, settled: r.settled }]));
    const lines = linesOf(await withFlags(supabase, n.lines.map((r) => ({ ...r, id: r.part_id }))));
    const scopes = await scopesOf(supabase, [...lines].map(([id, some]) => ({ id: Number(id), total: counts.get(id)?.total ?? 0, parts: some.filter((p) => !p.fact).map((p) => Number(p.id)) })));
    return { counts, lines, scopes: new Map([...scopes].map(([id, x]) => [s(id), x])) };
  });
  const [{ data }, { data: openRows }, { data: byTheme }, { data: partRows }, ruleOf] = await Promise.all([
    supabase.from("list_follows").select(`list_id, way, position, on_home, whole, lists(id,name,slug,icon,hue,tick_word,show_total,left_at,for_friends,list_people(can_add),${MARK_COLS},own:entity_types!lists_category_id_fkey(key),catalogues(entity_types(key,under:shown_under_id(key))))`)
      .eq("user_id", user.id).order("position").order("followed_at"),
    countsOnly ? { data: [] } : supabase.from("user_list_settings").select("list_id").eq("user_id", user.id).eq("parts_open", true),
    countsOnly ? { data: null } : supabase.rpc("my_home_themes"),
    supabase.rpc("my_chosen_parts"),
    getTotalRules(),
  ]);
  const { themes = [], lists: themesOf = {}, layout } = (byTheme ?? {}) as { themes?: HomeTheme[]; lists?: Record<string, number[]>; layout?: HomeLayout | null };
  const unfolded = new Set((openRows ?? []).map((r) => s(r.list_id)));
  const rows = ((data ?? []) as unknown as { on_home: boolean; whole: boolean; lists: (ListRec & { left_at: string | null; for_friends: boolean; /** Only your own place on it. */ list_people: { can_add: boolean }[]; /** The category of the list itself, where its things don’t say it. */ own: { key: string } | null; catalogues: { entity_types: { under: { key: string } | null } | null } | null }) | null }[])
    .flatMap((r) => (r.lists ? [{ onHome: r.on_home, whole: r.whole, rec: r.lists }] : []));
  const recs = rows.map((r) => r.rec);
  const partsOf = new Map<string, PartRef[]>();
  for (const r of (partRows ?? []) as ChosenRow[]) {
    partsOf.set(s(r.list_id), [...(partsOf.get(s(r.list_id)) ?? []), { id: s(r.part_id), name: r.name, code: r.code, fact: r.fact, own: r.own }]);
  }
  const flagged = await withFlags(supabase, [...partsOf.values()].flat());
  const codes = new Map(flagged.map((p) => [p.id, p.code]));
  for (const parts of partsOf.values()) for (const p of parts) p.code = codes.get(p.id) ?? null;
  const lists = summarise(recs, new Map(), new Set(recs.map((r) => s(r.id))), ruleOf, waysOf(data)).map((l, i) => ({
    ...l, open: recs[i].visibility === "public", away: awayOf(recs[i], user.id), folded: !unfolded.has(l.id), onHome: rows[i].onHome, parts: rows[i].whole ? null : partsOf.get(l.id) ?? [], themes: themesOf[l.id] ?? [],
    category: recs[i].own?.key ?? recs[i].catalogues?.entity_types?.under?.key ?? l.categoryKey,
  }));
  return { lists, themes, layout: layout ?? { themes: null, open: [] }, numbers };
}

/** The same rules as list_unfollowed() in the database: what goes with following it can't be put back by Undo. */
function awayOf(l: { owner_id: string | null; visibility: string; left_at: string | null; for_friends: boolean; list_people: { can_add: boolean }[] }, me: string): HomeList["away"] {
  if (l.owner_id === me) return "delete";
  if (l.left_at) return "gone";
  if (l.visibility === "private" && !l.for_friends) return "link";
  return l.list_people.some((p) => l.visibility === "private" || !p.can_add) ? "help" : "unfollow";
}

/** Ids of the themes with at least one public list. */
export async function usedThemes(): Promise<Set<number>> {
  const base = await shared(sharedExplore, async () => readExplore(await createClient())).catch(() => null);
  return new Set(Object.values(base?.under ?? {}).flat());
}

/** The lists you follow with their numbers, for the profile. */
export async function getFollowedLists(): Promise<(Omit<FollowedList, "lines"> & Count)[]> {
  const { lists, numbers } = await getHomeLists(true);
  const { counts } = await numbers;
  return lists.map((l) => ({ ...l, done: 0, total: 0, ...counts.get(l.id) }));
}

export type ListSort = "rank" | "newest" | "oldest" | "az" | "visited" | "logged" | "stars" | "near";
export type ListFilter = "all" | "logged" | "through" | "notyet" | "later";
export const SORT_LABEL: Record<ListSort, string> = {
  rank: "Ranking", newest: "Newest first", oldest: "Oldest first", az: "A to Z", /** On screen with the word of the list ("Date driven"). */ visited: "Date visited", logged: "Last logged", stars: "Your rating", near: "Nearest first",
};
export const FILTER_LABEL: Record<ListFilter, string> = {
  all: "Everything", logged: "Only logged", through: "Only through other logs", notyet: "Only not yet", later: "Only for later",
};
export type ListOpts = { sort?: string; filter?: string; q?: string; all?: boolean; part?: string; from?: number; fact?: string; /** That part as a list of its own, not as a filter on the big one. */ own?: boolean; /** The map and the pills may come after the rest (`soon` in the answer). */ soon?: boolean };
type SP = Record<string, string | string[] | undefined>;
/** List settings from the address: sort, filter, q, all, part. */
export function listOpts(sp: SP): ListOpts {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const from = Number(one("from"));
  return {
    sort: one("sort"), filter: one("filter"), q: one("q")?.slice(0, 80), all: one("all") === "1", part: one("part"), fact: one("fact"), own: one("own") === "1",
    from: Number.isInteger(from) && from > 0 ? Math.min(from, 1_000_000) : undefined,
  };
}

export type ViewRow = {
  id: string; name: string; slug: string; rank: number | null; type: string;
  done: boolean; logged: boolean; wished: boolean; rating: number | null; year: number | null; country: string | null; via?: Via | null;
  place?: string | null; logged_year?: number | null; note?: string | null; street?: string | null; local?: string | null; closed?: string | null; reopens?: string | null; /** Closed and not done: at the bottom, and not in the total. */ shut?: boolean | null; metres?: number | null; moments?: unknown; /** Of what left a list: the last year it was on it, and what it had. */ until?: number; had?: string | null;
};
export const rowOf = (r: ViewRow, /** On a list of runs. */ runs = false): ListRow => ({
  entityId: r.id, name: branchName(r.type, r.name, r.street), slug: r.slug, rank: r.rank, ordinal: null, categoryKey: r.type,
  done: r.done, logged: r.logged, wished: r.wished, rating: r.rating, year: r.year, country: r.country, via: r.via ?? null, place: placeOf(runs ? "run" : r.type, r.place, r.country), local: r.local?.normalize("NFKC") ?? null, loggedYear: r.logged_year ?? null, note: r.note ?? null, closed: r.shut ? closedText(r.closed, r.reopens)?.replace(/^Closed, r/, "R") : closedText(r.closed, r.reopens), ...(r.shut && { shut: true }), metres: r.metres ?? null, moments: readMoments(r.moments),
});

/** The rows with the series they are in, for races and the like. `ask` goes out together with the question for the rows. */
const askSaid = (db: Awaited<ReturnType<typeof createClient>>) => shared(sharedSaid, () => readSaid(db)).catch(() => NOTHING_SAID);
function withSaid(rows: ListRow[], all: SaidRows, listId: string, fact: string | null = null): ListRow[] {
  const say = sayer(all, listId, fact);
  return rows.map((r) => { const said = say(r.entityId, r.name); return said.length ? { ...r, said: said.join(", ") } : r; });
}

/** Lists longer than this open with a few names and "Show all". */
const LONG = 30;
/** So many of what is left stand on top. */
export const FEW_LEFT = 3;
/** Names shown before "Show all": 8 on a phone, 16 on a computer (the extra 8 are hidden by CSS below 1000 px). */
export const FEW = 8, FEW_DESK = 16;
/** What you ticked shows at once, up to so many. */
const TICKED = 200;
/** Rows per page once "Show all" is on. */
const PAGE = 500;
/** From here on the first names come from my_long_list_page(), which doesn't read the whole list. */
const VERY_LONG = 10_000;
/** More places than this and the still map shows them in groups. */
const MAX_POINTS = 4000;
const YEAR_FIRST = new Set(["film", "book", "lego_set", "car", "musical", "opera"]);

/** One row of part chips. The first belongs to the whole list, the next ones to a continent or country. */

/**
 * One list, ticked and unticked together. A filter hides rows; a part (continent, country or city) changes
 * what counts, so total and count follow it. Sorting, filtering and search run here, so a long list
 * sends only the rows on screen.
 */
export { branchName };

/** The facts about what you ticked on a list, or on one part of it. Nothing when it can't be read: the list itself is what counts. */
export async function getListFacts(listId: string, part: string | null, category: string | null): Promise<{ facts: Fact[]; pinned: string[] }> {
  const supabase = await createClient();
  const [{ data }, { data: pins }, outOf] = await Promise.all([
    supabase.rpc("my_list_facts", { p_list_id: Number(listId), p_part: part ? Number(part) : null }),
    supabase.from("list_fact_pins").select("fact").eq("list_id", listId),
    getRatingOutOf(),
  ]);
  return { facts: data ? factsOf(data as RawFacts, category, outOf) : [], pinned: (pins ?? []).map((p) => String(p.fact)) };
}

/** What somebody typed on their own list and we have by now. */
export async function getKnown(listId: string): Promise<Known[]> {
  const { data } = await (await createClient()).rpc("my_known", { p_list: Number(listId) });
  return (data ?? []) as Known[];
}

/** "Merge with Musicals": the list of ours that nearly all of your own list fits, once. */
export async function getMergeOffer(listId: string): Promise<MergeOffer | null> {
  const { data } = await (await createClient()).rpc("my_merge_offer", { p_list: Number(listId) });
  return data as MergeOffer | null;
}
/** Where a list went that isn't there any more, for old links to it. */
export async function getWent(slug: string): Promise<string | null> {
  const { data } = await (await createClient()).rpc("list_went", { p_slug: slug });
  return data as string | null;
}

/** Facts with things named as everywhere in the app. */
export function factsOf(raw: RawFacts, category: string | null, outOf: OutOf): Fact[] {
  // A street says little without its city: "Damrak 8, Amsterdam". Two of them on one line go by their cities.
  const branch = (t: ThingRef) => isBranch(t.type) && t.city;
  const name = (t: ThingRef) => {
    const short = branchName(t.type, t.name, t.street);
    return branch(t) && short !== t.name ? `${short}, ${t.city}` : short;
  };
  return listFacts(raw, category, name, (t) => branch(t) || name(t), outOf);
}

/** The list itself, the same for everybody. Shared by the page and its title. */
const getListBase = cache(async (slug: string): Promise<ListBase | null> => {
  const own = async () => readListBase(await createClient(), slug);
  // Not in the shared cache: a list somebody made, or one only you can see.
  return (await shared(() => sharedListBase(slug), own)) ?? own();
});
/** What a list, or a part of it, looks like before anything else is known. Null: not there, or made by somebody else, whose page can differ. */
export async function getListTop(slug: string, key?: string): Promise<{ name: string; categoryKey: string | null; look: ListLook } | null> {
  const l = (await getListBase(slug))?.rec;
  return l && (!l.owner_id || l.owner_id === (await getUser())?.id) ? { name: (await getListName(slug, key)) ?? l.name, categoryKey: l.catalogues?.entity_types?.key ?? null, look: { icon: l.icon, hue: l.hue } } : null;
}

/** key: of a part of it, as listHref() writes it. */
export async function getListName(slug: string, key?: string): Promise<string | null> {
  const base = await getListBase(slug);
  if (!base || !key) return base?.rec.name ?? null;
  const { rec: l } = base, open = !l.owner_id && l.visibility !== "private";
  const ask = async (fn: SharedFn, args: Record<string, string | number | null>) => {
    const direct = async () => (await (await createClient()).rpc(fn, args)).data as unknown;
    return open ? shared(() => sharedRpc(fn, args), direct).catch(() => null) : direct();
  };
  if (key.includes(":")) {
    const type = typeItems((await ask("list_facts", { p_list: l.id, p_part: null })) as FactParts | null).find((t) => t.fact === key);
    return type?.called ?? (type ? followedName(l.name, [type]) : l.name);
  }
  if (!/^\d{1,18}$/.test(key)) return l.name;
  const direct = async () => readPart(await createClient(), l.id, key);
  const part = await (open ? shared(() => sharedPart(l.id, key), direct) : direct()).catch(() => null);
  return part ? followedName(l.name, [part]) : l.name;
}

/** A list that allows following a country allows a US state too. */
const followKinds = (set: string[] | null) => (!set ? ["continent", "country", "state", "city"] : set.includes("country") ? [...set, "state"] : set);

/** One page of a list, nearest first. */
export type NearAsk = { listId: string; part: string | null; filter: ListFilter; q: string; fact: string | null; limit: number; from: number; long: boolean; runs?: boolean };
/** The same rows as the page itself has, measured from the spot of the phone. Null when it didn't load. */
export async function getNearRows(a: NearAsk, at: { lat: number; lng: number }): Promise<ListRow[] | null> {
  const db = await createClient(), says = askSaid(db);
  const { data, error } = await db.rpc(a.long ? "my_long_list_page" : "my_list_page", {
    p_list_id: Number(a.listId), p_part: a.part ? Number(a.part) : null, p_filter: a.filter, p_sort: "near", p_q: a.q || null,
    p_limit: a.limit, p_offset: a.from, ...(a.fact ? { p_fact: a.fact } : {}), p_lat: at.lat, p_lng: at.lng,
  });
  return error || !data ? null : withSaid((data as { rows: ViewRow[] }).rows.map((r) => rowOf(r, a.runs === true)), await says, a.listId, a.fact);
}

/** What can be added to a list that shows only your own. near: the city it is measured from. more: there is more than this. */
export type AddAnswer = { rows: ListRow[]; /** On a list with the homes of a sport: other venues with these words, for who saw it there. */ guests?: ListRow[]; /** What lost its star, for who went while it had one. */ had?: ListRow[]; near: string | null; more: boolean; /** On a list where a missing place can be added: what we know of and isn't on it. */ missing?: Missing[] | null; /** Nothing there has a place, so a name is enough. */ named?: boolean; /** The details that the form for a new one asks. */ asks?: Asked[]; /** Where a map to point on opens. */ around?: { lat: number; lng: number } | null };
const ADD_ROWS = 40;
/** Before a search: what is around you, or else the list's own order, or from A to Z. Of all cities the best known come first, not the villages next door. With one: everything with that name, also what is on your list. */
/** An address as a map gives it, with the name before it, has to fit. */
const MOST_TYPED = 160;
/** What to look for on a list. On a very long one a single letter finds thousands, so that waits for the next. */
function searchFor(typed: string, chain: ReturnType<typeof chainOf>, total: number) {
  const q = wordsFor(chain, typed.slice(0, MOST_TYPED));
  return total > VERY_LONG && /^[a-z0-9]$/i.test(q) ? "" : q;
}

export async function getRowsToAdd(listId: string, typed: string, fact: string | null, part: string | null = null, runs = false, /** Also what was on it and keeps counting for who went then. */ past = false): Promise<AddAnswer | null> {
  const db = await createClient(), id = Number(listId), says = askSaid(db);
  const own = async () => (await db.rpc("list_basics", { p_list: id })).data as Basics | null;
  const [about, here] = await Promise.all([shared(() => sharedLongBasics(id, VERY_LONG), async () => null).catch(() => null).then((b) => b ?? own()), typed.length > 1 || fact ? null : getNearSpot().catch(() => null)]);
  if (!about) return null;
  let q = searchFor(spelled(typed), null, about.total);
  const spot = about.placed && !(about.ranked && about.total > VERY_LONG) ? here : null;
  const missing = part ? null : missingFor(listId, q).catch(() => null);
  const guests = about.hosts && !part && q.length > 2 ? db.rpc("my_hosts_to_add", { p_list: id, p_q: q }).then((r) => ((r.data ?? []) as ViewRow[]).map((r) => rowOf(r))) : null;
  const had = past && q.length > 2 ? db.rpc("my_list_past", { p_list: id, p_q: q }).then((r) => ((r.data ?? []) as ViewRow[]).map((r) => ({ ...rowOf(r), extra: `${r.had ?? "On it"} until ${r.until}` }))) : null;
  const ask = (fn: string, q: string) => db.rpc(fn, { p_list_id: id, p_part: part ? Number(part) : null, p_filter: q ? "all" : "notyet", p_sort: spot ? "near" : about.ranked ? "rank" : "az", p_q: q || null, p_limit: ADD_ROWS, p_offset: 0,
    ...(fact ? { p_fact: fact } : {}), ...(spot ? { p_lat: spot.lat, p_lng: spot.lng } : {}) });
  // Never the slow one after the quick one: when that ran out of time, this would only make it wait longer.
  const fn = about.total > VERY_LONG && !fact ? "my_long_list_page" : "my_list_page", { data } = await ask(fn, q);
  if (!data) return null;
  let page = data as { matched: number; rows: ViewRow[] };
  // Nothing with all these words: perhaps an address as a map gives it, which ours writes shorter.
  if (q && !page.rows.length) {
    const again = await firstTry(q, async (q) => {
      const got = (await ask(fn, q)).data as typeof page | null, rows = got?.rows.filter((r) => !otherHouse(q, `${r.name} ${r.street ?? ""} ${r.local ?? ""}`));
      return rows?.length ? { matched: got!.matched, rows } : null;
    });
    if (again) { q = again.q; page = again.got; }
  }
  return { rows: withSaid(page.rows.map((r) => ({ ...rowOf(r, runs), metres: null })), await says, listId, fact), near: spot?.name ?? null, more: page.matched > page.rows.length, guests: (await guests) ?? [], ...(had && { had: await had }), ...(await missing) };
}

/** What you logged on a list that changes with the years and is no longer on it, the latest first. It counts for nothing and only you see it. */
export async function getLeft(listId: string, runs: boolean): Promise<ListRow[]> {
  const db = await createClient(), says = askSaid(db), { data } = await db.rpc("my_list_left", { p_list: Number(listId) });
  return withSaid(((data ?? []) as ViewRow[]).map((r) => ({ ...rowOf(r, runs), loggedYear: null, extra: `On it until ${r.until}` })), await says, listId);
}

/** Close enough to be "near you", from the middle of the city somebody is in. */
const NEAR_YOU = 50_000;
/** The nearest three of a catalogue that somebody doesn't have yet. */
export async function getNearYou(listId: string, runs: boolean): Promise<ListRow[]> {
  const db = await createClient(), id = Number(listId), says = askSaid(db);
  const [user, about, spot] = await Promise.all([getUser(), shared(() => sharedLongBasics(id, VERY_LONG), async () => null).catch(() => null).then(async (b) => b ?? (await db.rpc("list_basics", { p_list: id })).data as Basics | null), getNearSpot().catch(() => null)]);
  if (!user || !about?.placed || !spot) return [];
  const { data } = await db.rpc(about.total > VERY_LONG ? "my_long_list_page" : "my_list_page", { p_list_id: id, p_part: null, p_filter: "notyet", p_sort: "near", p_q: null, p_limit: 3, p_offset: 0, p_lat: spot.lat, p_lng: spot.lng });
  // From the middle of a city a distance per thing would say nothing, so it only decides what is near.
  return withSaid(((data as { rows: ViewRow[] } | null)?.rows ?? []).map((r) => rowOf(r, runs)).filter((r) => r.metres != null && r.metres <= NEAR_YOU).map((r) => ({ ...r, metres: null })), await says, listId);
}

/** The pills of a list and what they need. */
export type Pills = { partChoices: PartChoices | null; topLists: TopList[]; inside: InsideList[]; topTypes: string[]; onHome: string[] };

export async function getList(slug: string, opts: ListOpts = {}) {
  const supabase = await createClient();
  const [base, user] = await Promise.all([getListBase(slug), getUser()]);
  if (!base) return null;
  // Read at the end, so it goes out now, together with the rest.
  void getTotalRules();
  const { rec: l, parts, byContinent } = base;
  const says = askSaid(supabase);

  const mine = !!user && l.owner_id === user.id, open = l.visibility !== "private";
  const wanted = opts.part && /^\d{1,18}$/.test(opts.part) ? opts.part : null;
  const none = Promise.resolve({ data: null });
  // Everything about you goes out now and is read further down, together with the rows.
  const aboutYou = Promise.all([
    user ? supabase.from("list_follows").select("on_home,whole,way").eq("user_id", user.id).eq("list_id", l.id).maybeSingle() : none,
    user ? supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "list").eq("subject_id", l.id).maybeSingle() : none,
    l.owner_id ? supabase.from("profiles").select("username,display_name,avatar_url").eq("id", l.owner_id).maybeSingle() : none,
    // The maker of a public list: was the line about sharing on screen, and how many others follow it?
    mine && open ? supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "share").eq("subject_id", l.id).maybeSingle() : none,
    mine && open ? supabase.rpc("list_follower_counts", { p_list_ids: [l.id] }) : none,
    // Somebody else's: did you join it through a link? Your own private one: does anybody else see it?
    user && l.owner_id && !mine ? supabase.from("list_people").select("can_add").eq("list_id", l.id).eq("user_id", user.id).maybeSingle() : none,
    mine && !open ? supabase.rpc("my_list_links", { p_list: l.id }) : none,
    // What you suggested there yourself, for as long as nobody answered.
    user && l.owner_id && !mine ? supabase.rpc("my_list_ideas", { p_list: l.id }) : none,
    // What its maker shows with the things: the first photo of each comes first, because an answer stops at a thousand rows.
    l.owner_id ? supabase.from("list_photos").select("id,entity_id,storage_path").eq("list_id", l.id).order("position").order("id") : none,
    // Pasted names that could be several things.
    mine ? supabase.from("list_members").select("entity_id").eq("list_id", l.id).eq("which", true).eq("excluded", false) : none,
    // What lost its star and stays here for you.
    user && l.left_rule === "counts" && l.left_as ? supabase.from("list_waiting").select("entity_id").eq("list_id", l.id).eq("user_id", user.id).eq("how", "kept") : none,
  ]);
  // "New in 2027", the same for everybody.
  const newArgs = { p_list: l.id }, newOnes = l.edition && l.left_rule === "shows" && !l.owner_id
    ? shared(() => sharedRpc("list_new_ones", newArgs), async () => (await supabase.rpc("list_new_ones", newArgs)).data as unknown).catch(() => null) : null;

  // On a list you follow, a part can stand on Home as a line below it. The button only shows when you look at a part.
  const lines = user && (parts.length || base.factKeys.length) ? supabase.rpc("my_list_lines", { p_list_ids: [l.id] }).then((r) => linesOf(r.data).get(s(l.id)) ?? []) : Promise.resolve([]);

  // The part you look at is in the address.
  const direct = () => readPart(supabase, l.id, wanted!);
  const at = wanted ? await (l.owner_id || !open ? direct() : shared(() => sharedPart(l.id, wanted), direct)).catch(() => null) : null;
  const part: PartRef | null = at ? (await withFlags(supabase, [{ id: s(at.entity_id), name: at.name, code: at.code ?? null }]))[0] : null;

  const catKey = l.catalogues?.entity_types?.key ?? null;
  // Nobody ticks off every artist: Concerts opens on who you saw, and a search finds the rest. A part of it is a list like any other.
  const yoursFirst = !!user && l.yours_first && !wanted && !opts.fact;
  const names = l.yours_first && !wanted && !opts.fact ? shared(sharedNameCounts, () => readNameCounts(supabase)).then((n) => n[catKey ?? ""] ?? 0, () => 0) : 0;
  let filter: ListFilter = (["logged", "through", "notyet", "later"] as const).find((x) => x === opts.filter) ?? (yoursFirst && !opts.filter && !(opts.q ?? "").trim() && !opts.all ? "logged" : "all");
  let q = searchFor(opts.q ?? "", chainOf(catKey, slug), base.total);
  // A part by a fact ("setting:indoor"), only on a list that has that fact: Home keeps the address when you switch lists.
  const fact = opts.fact && FACT.test(opts.fact) && base.factKeys.includes(opts.fact.split(":")[0]) ? opts.fact : null;

  // The database sorts, filters and pages; only the rows on screen come back.
  type Page = { total: number; /** Closed and not done, so not in the total. */ shut?: number; done: number; through?: number; matched: number; ranked: boolean; years: boolean; rated: boolean; dated: boolean; visits?: number | null; rows: ViewRow[] };
  // Signed out, everybody sees the same, so it comes from the shared cache (somebody's own list never does).
  const rpc = async (fn: SharedFn, args: Record<string, string | number | null>, keep = true): Promise<unknown> => {
    const direct = async () => (await supabase.rpc(fn, args)).data as unknown;
    return keep && !user && !l.owner_id ? shared(() => sharedRpc(fn, args), direct).catch(() => null) : direct();
  };
  // The types of a list are the same for everybody, also when you are signed in.
  const factArgs = { p_list: l.id, p_part: part ? Number(part.id) : null };
  const facts = !base.factKeys.length ? null : l.owner_id || !open ? rpc("list_facts", factArgs)
    : shared(() => sharedRpc("list_facts", factArgs), async () => (await supabase.rpc("list_facts", factArgs)).data as unknown).catch(() => null);
  // A type has a number like a place has, so on its own it is found the same way. Together with a place it is a filter.
  const alone = fact && !part ? typeItems((await facts) as FactParts | null).find((t) => t.fact === fact) ?? null : null;
  const ownPage = !!opts.own && !!part !== !!fact;
  const partId = part ? Number(part.id) : alone ? Number(alone.id) : null;
  const byFact: Record<string, string> = fact && !alone ? { p_fact: fact } : {};
  // As far as we know before asking: a part has its own number.
  const known = { ...base, total: at?.members ?? alone?.members ?? base.total };
  // A failed read (a time limit, say) must not look like an empty list: say so instead.
  let failed = false;
  // Nearest first: until the phone says where it is, the middle of the city somebody seems to be in will do.
  const measurable = base.placed && catKey !== "country" && catKey !== "continent";
  const spot = measurable && (opts.sort || l.default_order) === "near" ? await getNearSpot().catch(() => null) : null;
  const page = async (sort: ListSort, limit: number, whole = false, from = opts.from ?? 0) => {
    const args = {
      p_list_id: l.id, p_part: partId, p_filter: whole ? "all" : filter, p_sort: sort, p_q: whole ? null : q || null,
      p_limit: limit, p_offset: whole ? 0 : from, ...byFact,
      ...(sort === "near" && spot ? { p_lat: spot.lat, p_lng: spot.lng } : {}),
    };
    const keep = !args.p_q && sort !== "near";
    // Thousands of things, also when you look at one part of them: a function that finds the first ones without reading all.
    // What it leaves out, we know already.
    // Without an answer in time it never goes on to the slow one: that kept the whole app waiting (29 Dec 2026).
    const quick = base.total > VERY_LONG && !byFact.p_fact, data = await rpc(quick ? "my_long_list_page" : "my_list_page", args, keep);
    if (data && quick) return { ...(data as Page), ranked: known.ranked, years: known.years };
    if (!data) failed = true;
    return (data ?? { total: 0, done: 0, matched: 0, ranked: false, years: false, rated: false, dated: false, rows: [] }) as Page;
  };
  const limitFor = (total: number) =>
    total > LONG && !q && !opts.all && (filter === "all" || filter === "notyet") ? FEW_DESK : PAGE;
  const sortsFor = (f: { ranked: boolean; years: boolean; rated: boolean; dated: boolean }): ListSort[] => [
    ...(f.ranked ? ["rank" as const] : []), ...(f.years ? ["newest" as const, "oldest" as const] : []),
    ...(measurable ? ["near" as const] : []), "az", ...(f.rated ? ["stars" as const] : []), ...(f.dated ? ["visited" as const] : []), "logged",
  ];
  const startFor = (f: { ranked: boolean; years: boolean; total: number }, sorts: ListSort[]): ListSort =>
    sorts.find((x) => x === l.default_order)
      ?? (f.ranked ? "rank" : f.years && YEAR_FIRST.has(catKey ?? "") ? "newest" : f.total > LONG ? "logged" : "az");

  // The map only where it helps: countries as shapes, or places as dots (grouped when there are very many). It loads
  // together with the rows.
  const wholeMap = catKey === "country" ? page("az", PAGE, true) : null;
  // The dots of our own lists are the same for everybody, so they come from the shared cache, and yours go on top of them.
  const pointArgs = { p_list_id: l.id, p_part: partId, p_max: MAX_POINTS, ...byFact };
  const everywhere = (fn: SharedFn, args: Record<string, string | number | null>) => (l.owner_id || !open ? rpc(fn, args)
    : shared(() => sharedRpc(fn, args), async () => (await supabase.rpc(fn, args)).data as unknown)).catch(() => null);
  // Nothing ticked on a very long list: the map opens on the city somebody seems to be in.
  const nearby = async () => {
    const at = await getNearSpot().catch(() => null);
    if (!at) return null;
    const [w, south, e, n] = around([at.lng, at.lat]);
    const places = await everywhere("list_map_view", { p_list_id: l.id, p_west: w, p_south: south, p_east: e, p_north: n, p_most: MAX_POINTS }) as [number, number, string][] | null;
    return places && { at: [at.lng, at.lat] as [number, number], places: places.map(([lng, lat]): [number, number] => [lng, lat]) };
  };
  const points = catKey === "country" || catKey === "continent" ? null
    : Promise.all([
      everywhere("my_list_points", pointArgs) as Promise<Points | null>,
      user ? supabase.rpc("my_ticked_points", { p_list_id: l.id, p_part: partId, ...byFact }).then(({ data }) => (data ?? []) as OwnPoint[]) : [],
    ]).then(async ([all, own]) => {
      if (!all?.grouped) return { all: all && tickPoints(all, own), own, near: null };
      return { all, own, near: own.length || partId || byFact.p_fact ? null : await nearby() };
    });
  // The few parts that fit you: what you follow, where you ticked most, where you are now.
  const pills = parts.length && !ownPage ? getNearCity().catch(() => null).then((c) => rpc("my_part_pills", { p_list: l.id, p_city: c ? Number(c.id) : null })) : null;
  // Looking at a part, the top of the page still counts the whole list.
  const whole = user && !ownPage && (partId || byFact.p_fact) ? progressFor([l.id]) : null;
  // The lists somebody made of the best of these in one city ("Top museums in London"): a button beside the places.
  const tops: Promise<TopList[]> = l.owner_id || l.city_id || l.left_at || !parts.length || ownPage ? Promise.resolve([])
    : shared(sharedExplore, () => readExplore(supabase)).catch(() => NO_LISTS).then((x) => x.lists
      .filter(({ rec }) => rec.is_official && rec.city_id && rec.id !== l.id && rec.catalogues?.entity_types?.key === catKey && /^Top /.test(rec.name))
      .map(({ rec, total }) => ({ id: s(rec.id), name: rec.name, slug: rec.slug, total, cityId: s(rec.city_id!) })).sort((a, b) => a.name.localeCompare(b.name)));
  // The smaller lists inside this one (Booker, in Books), the famous ones first. All of it is known already.
  const insideNow = l.owner_id || l.left_at || ownPage ? [] : shared(sharedExplore, () => readExplore(supabase)).catch(() => NO_LISTS).then((x) => x.lists
    .filter((x) => x.partOf === s(l.id) && x.total > 0 && x.rec.visibility === "public").sort((a, b) => Number(b.famous) - Number(a.famous) || b.followers - a.followers || b.total - a.total));
  // When every row would say the same city or country, they say something else.
  const sameArgs = { p_list: l.id, p_part: part ? Number(part.id) : null };
  const same = (l.owner_id || !open ? rpc("list_same_place", sameArgs)
    : shared(() => sharedRpc("list_same_place", sameArgs), async () => (await supabase.rpc("list_same_place", sameArgs)).data as unknown)).catch(() => null) as Promise<SamePlace | null>;
  // Only then() sends a question: without it this one would leave when everything else is back.
  const ticksPerType = user && base.factKeys.length ? supabase.rpc("my_type_ticks", { p_list: l.id }).then((r) => r) : none;

  // The order and length follow from the list itself. Only a part can differ (no ranked things in it, say), or ratings you
  // never gave: then once more.
  const maybe = sortsFor({ ...known, rated: true, dated: true });
  const guess = maybe.find((x) => x === opts.sort) ?? startFor(known, maybe);
  const guessLimit = limitFor(known.total);
  // The badge of a list they finished before, also when something came after.
  const badgeAsked = user && !l.yours_first ? supabase.rpc("my_list_badge", { p_list: l.id, p_part: ownPage ? partId : null }).then((r) => r.data as KeptBadge | null, () => null) : null;
  let pg = await page(guess, guessLimit);
  // A catalogue opens on what you logged. With nothing yet there is only the rest to show.
  if (filter === "logged" && !opts.filter && !failed && pg.matched === 0) { filter = "all"; pg = await page(guess, limitFor(known.total)); }
  // An address as a map gives it has more words than ours: then with fewer of them.
  if (q && !failed && pg.matched === 0) {
    const typed = q, again = await firstTry(typed, async (x) => { q = x; const got = await page(guess, guessLimit); return got.matched ? got : null; });
    if (again) pg = again.got; else q = typed;
  }
  const sorts = sortsFor(pg);
  const long = pg.total > LONG;
  const sort: ListSort = failed ? guess : sorts.find((x) => x === opts.sort) ?? startFor(pg, sorts);
  const limit = failed ? guessLimit : limitFor(pg.total);
  if (!failed && (sort !== guess || (limit > guessLimit && pg.matched > pg.rows.length + (opts.from ?? 0)))) {
    pg = await page(sort, limit);
  }
  const rowsIn = pg.rows.slice(0, limit);
  const { total, done, matched } = pg;
  // What you ticked comes first in this order, and all of it shows at once (Alex, 2 Jan 2027). Only who ticked more than the first rows waits for the others.
  const yours = limit === FEW_DESK && sort === "logged" && !!user && rowsIn.length === FEW_DESK && rowsIn.every((r) => r.done) ? Math.min(done, TICKED) : 0;
  if (yours > FEW_DESK) {
    const had = new Set(rowsIn.map((r) => r.id)), rest = await page(sort, yours - FEW_DESK, false, FEW_DESK);
    failed = false;
    rowsIn.push(...rest.rows.filter((r) => r.done && !had.has(r.id)));
  }
  const shows = rowsIn.length, cut = limit === FEW_DESK && matched > shows + 2;
  const more = !cut && matched > (opts.from ?? 0) + rowsIn.length ? (opts.from ?? 0) + rowsIn.length : null;

  const [followedRes, explainedRes, ownerRes, sharedRes, countRes, joinedRes, linksRes, ideasRes, photoRes, whichRes, hadRes] = await aboutYou;
  const hadIds = new Set(((hadRes.data ?? []) as { entity_id: number }[]).map((r) => s(r.entity_id))), newIds = new Set((await newOnes as string[] | null) ?? []);
  const extraOf = (id: string) => (hadIds.has(id) ? { extra: l.left_as! } : newIds.has(id) ? { extra: `New in ${l.edition}` } : {});
  const photos: Record<string, string[]> = {};
  for (const p of (photoRes.data ?? []) as { entity_id: number; storage_path: string }[]) (photos[s(p.entity_id)] ??= []).push(p.storage_path);
  const joined = joinedRes.data as { can_add: boolean } | null, links = linksRes.data as { look: string | null; add: string | null; people: unknown[] } | null;
  const owner = ownerRes.data as { username: string | null; display_name: string | null; avatar_url: string | null } | null;
  const follow = followedRes.data as { on_home: boolean; whole: boolean; way: Way | null } | null;
  const linesOnHome = async () => (follow ? (await lines).map((p) => p.id) : []);

  const readMap = async (): Promise<MapData | null> => {
    if (wholeMap) return listMap((await wholeMap).rows, { aspect: 2 });
    if (!points) return null;
    const { all, own, near } = await points, mine = !partId && !byFact.p_fact;
    if (!all || all.count < 2 || all.count <= total / 2) return null;
    const map = all.grouped ? longMap(all.points, own, { mine, near }) : pointsMap(all.points, 2, mine);
    return map && (await filedLists()).includes(s(l.id)) ? { ...map, filed: true } : map;
  };

  // A type that everything on the list has narrows nothing: "Marathon" on the World Marathon Majors. And a list that fits on one screen needs no types: "Mammals" on The Little Five.
  const answered = ((await facts) as FactParts | null) ?? null, counted = answered && { ...answered, facts: answered.facts.filter((f) => partId || ((fact || answered.total > SHORT_UP_TO) && !f.values.some((v) => v.all >= answered.total))) }, 
    // A catalogue doesn't say how long it is, only that a type leaves out most of it: "Techno" among clubs whose music is mostly unknown.
    factParts = counted && l.yours_first ? { total: 0, facts: counted.facts.map((f) => ({ ...f, thin: f.known * 2 < counted.total })) } : counted;
  const types = typeItems(factParts), type = types.find((t) => t.fact === fact) ?? null;
  const partsToFollow = base.followMode !== "whole" && (parts.length > 0 || types.some((t) => t.own));
  const kinds = base.followMode !== "whole" ? followKinds(l.follow_parts) : [];
  const readPills = async (): Promise<Pills> => {
    const insideRecs = await insideNow;
    const [topLists, places, { data: perType }, onHome] = await Promise.all([tops, pills, ticksPerType, linesOnHome()]);
    const [mineInside, ruleOf] = await Promise.all([user && insideRecs.length ? progressFor(insideRecs.map((x) => x.rec.id)) : null, getTotalRules()]);
    const ticks = new Map(((perType ?? []) as { part_id: number; n: number }[]).map((r) => [s(r.part_id), r.n]));
    return {
      topLists, onHome, inside: insideRecs.map(({ rec, total, said, short }) => ({ id: s(rec.id), name: short || insideName(rec.name), series: !!said, slug: rec.slug, total, done: mineInside?.get(s(rec.id))?.done ?? 0, categoryKey: rec.catalogues?.entity_types?.key ?? null, look: { icon: rec.icon, hue: rec.hue }, rule: ruleOf(rec) })),
      partChoices: parts.length ? {
        pills: partItems(places), top: parts.map((p) => ({ ...p, kind: byContinent ? "continent" : "country" })),
        kinds, total: l.yours_first ? 0 : base.total, chosen: at && partItems([at])[0],
      } : null,
      // The three to show first: where you ticked most, then the biggest.
      topTypes: [...types].sort((a, b) => (ticks.get(b.id) ?? 0) - (ticks.get(a.id) ?? 0) || b.members - a.members).slice(0, 3).map((t) => t.id),
    };
  };
  // Follow is about what you look at: a place or a type. Of both together only the list can be followed, or one of the two.
  const seen = part && at && !fact ? { ...part, can: kinds.includes(partItems([at])[0].kind) && at.members >= 10 && at.members < base.total }
    : type && !part ? { id: type.id, name: type.name, code: null, fact, own: type.own, can: !!type.own } : null;
  const all = whole ? (await whole).get(s(l.id)) : null;
  // The part itself, as a list: a type in a place has a name but can't be followed.
  const named = [...(type ? [type] : []), ...(part ? [part] : [])];
  // A type of a catalogue that nobody can keep track of says no more about its size than the catalogue itself.
  const large = l.yours_first && !!type && !part && !type.own && total > TOTAL_UP_TO;
  const onHome = seen && named.length ? await linesOnHome() : [];
  const onScreen: OnScreen | null = named.length && !failed ? {
    name: type && part ? followedName(type.called ?? `${l.name}, ${type.name}`, [part]) : followedName(l.name, [type ? { ...type, own: type.called, fact } : part!]),
    done, total, large, part: seen && { ...seen, on: onHome.includes(seen.id) },
  } : null;
  const allDone = partId || byFact.p_fact ? all?.done ?? 0 : done, allTotal = partId || byFact.p_fact ? base.total : total;

  // Finished, or nearly: what is left stands apart, on top.
  const badge = await badgeAsked, count: Count = { done: ownPage ? done : allDone, total: ownPage ? total : allTotal, holds: !!badge?.holds, year: badge?.year ?? null };
  const rule = (await getTotalRules())(l), finished = !!user && !failed && !large && isFinished(count, rule), left = count.total - count.done;
  const looking = !!user && !failed && !q && filter === "all" && !opts.from && (ownPage || (!partId && !fact));
  const nearly = looking && count.total <= 1000 && (finished ? left > 0 : showsTotal(count, rule) && isNearly(count));
  const readFew = async (): Promise<ListRow[]> => {
    const all = pg.rows.length >= matched;
    const some = all ? pg.rows : ((await supabase.rpc("my_list_page", { p_list_id: l.id, p_part: ownPage ? partId : null, p_filter: "notyet", p_sort: sort === "near" ? "az" : sort, p_q: null, p_limit: 30, p_offset: 0, ...byFact })).data as Page | null)?.rows ?? [];
    const open = some.filter((r) => !r.done && !r.closed), again = (r: ViewRow) => Number(!!badge?.again.includes(s(r.id)));
    return withSaid((open.length ? open : some.filter((r) => !r.done && !r.shut)).sort((a, b) => again(b) - again(a)).slice(0, FEW_LEFT).map((r) => ({ ...rowOf(r, runs), metres: null, ...extraOf(r.id) })), await says, s(l.id), fact);
  };
  // After one that is finished: a list like it that they are part of the way on. Never a new one to start.
  const readNext = async () => {
    const [x, { data }] = await Promise.all([shared(sharedExplore, () => readExplore(supabase)).catch(() => NO_LISTS), supabase.rpc("my_lists_reached")]);
    const mine = new Map(((data ?? []) as (Count & { list_id: number })[]).map((r) => [r.list_id, r])), ruleOf = await getTotalRules();
    return x.lists.flatMap(({ rec }) => {
      const c = mine.get(rec.id), city = !!l.city_id && rec.city_id === l.city_id, same = city || rec.catalogues?.entity_types?.key === catKey;
      return c && same && rec.id !== l.id && rec.is_official && c.done < c.total && showsTotal(c, ruleOf(rec)) ? [{ name: rec.name, slug: rec.slug, categoryKey: rec.catalogues?.entity_types?.key ?? null, look: { icon: rec.icon, hue: rec.hue } as ListLook, word: rec.tick_word, done: c.done, total: c.total, city }] : [];
    }).sort((a, b) => Number(b.city) - Number(a.city) || b.done / b.total - a.done / a.total)[0] ?? null;
  };

  // On a list you do together: who else is on it, and who ticked these.
  const joint = l.together_at && !l.taken_down_at && (mine || joined) && !failed
    ? (await supabase.rpc("my_together", { p_list: l.id, p_things: rowsIn.map((r) => Number(r.id)) })).data as (Omit<Together, "people"> & { people: (Omit<Together["people"][number], "photo"> & { avatar: string | null })[] }) | null : null;
  const together: Together | null = joint && { ...joint, people: joint.people.map(({ avatar, ...p }) => ({ ...p, photo: photoUrl(avatar) })) };

  // The map and the pills take longest and stand apart on the page, so the page of a list shows without them and they follow.
  const mapSoon = opts.soon && !!user && (!!wholeMap || (!!points && base.placed));
  const map = mapSoon ? null : await readMap();
  // The lists inside it only decide this when there is nothing else, so the rows don't wait for them.
  const hasPills = parts.length > 0 || types.length > 0 || (await insideNow).length > 0, pillsSoon = opts.soon && !!user && hasPills && !ownPage;
  const { partChoices, topLists, inside, topTypes, onHome: pillsOnHome } = pillsSoon ? { partChoices: null, topLists: [], inside: [], topTypes: [], onHome } : await readPills();

  // From the middle of a city a distance per thing would say nothing: that needs the phone.
  const runs = catKey === "event" && !l.owner_id && l.list_log_fields.some((f) => f.field_key === "finish_time");
  const list = withSaid(rowsIn.map((r) => ({ ...rowOf(r, runs), metres: null, ...extraOf(r.id) })), await says, s(l.id), fact);
  return {
    /** What you logged and is no longer on it stands at the bottom. */ leaves: !!user && !l.owner_id && l.left_rule === "shows" && !partId && !fact && !q && !failed && more == null && (filter === "all" || filter === "logged"), /** What lost its star can be added by who went in time. */ past: l.left_rule === "counts" && !l.owner_id,
    id: s(l.id), name: l.name, slug: l.slug, /** Where others find it: its own address when somebody made it. */ path: l.address && owner?.username ? `/${owner.username}/l/${l.address}` : `/l/${l.slug}`, makerPhoto: photoUrl(owner?.avatar_url), description: l.description, categoryKey: catKey,
    /** Beside the count, when it isn’t the word of the category. */ word: follow?.way ?? l.tick_word, way: follow?.way ?? null,
    /** On our lists of venues a tick says what they saw there: the category of the list. On those of events, whether they took part or watched. */ saw: l.owner_id || l.left_at ? null : catKey === "stadium" ? l.own?.key ?? null : catKey === "event" ? (runs ? TOOK_PART : WATCHED) : null,
    /** Of ours, with races people take part in: of which sport. */ sport: runs ? l.own?.key ?? "any" : null, /** Races of a sport that people go and watch. */ races: catKey === "event" && !runs && !l.owner_id && !!manyOf(l.own?.key),
    /** What somebody can track here. */ tracks: !l.owner_id && !l.left_at && wayOptions(l.catalogues?.entity_types?.ways) ? { ways: l.catalogues!.entity_types!.ways!, way: follow?.way ?? null } : null,
    followed: !!follow, /** Off: only parts of it. */ followsWhole: follow?.whole ?? false, /** Parts of it can be followed: places of a kind it allows, or types, with at least ten things. */ partsToFollow, /** Follow asks which part first. */ asksPart: partsToFollow && base.followMode === "part", /** Off: you follow it, but Home leaves it out. */ listOnHome: follow?.on_home ?? true, /** After a tick it asks to follow it. */ offersFollow: !!user && !follow && !mine && !l.left_at && !l.taken_down_at && !(await getSaidNo()).has(l.id), /** A catalogue shows all of it only because nothing is logged yet: once they tick, it stays like that until the next visit. */ staysWhole: yoursFirst && filter === "all" && !opts.filter && !q, signedIn: !!user, mine, onlyMe: !open, /** Others can see what you did on it; you may turn that off. */ showsOthers: !!user && open && !l.left_at && !l.taken_down_at, /** You turned that off. */ hidden: !!user && await isHidden(l.id), look: { icon: l.icon, hue: l.hue },
    /** Its maker took it back; only those who followed it still see it. */ left: !!l.left_at, takenDown: !!l.taken_down_at,
    /** Private, and its maker shows it to you: you joined, or it is for friends. */ guest: !open && !mine && !l.left_at, /** Its friends see it, so you find it again on their profile. */ forFriends: l.for_friends, together, ideas: (ideasRes.data ?? []) as ListIdea[], canAdd: !!joined?.can_add,
    shared: !!links && (!!links.look || !!links.add || links.people.length > 0),
    showShare: mine && open && !sharedRes.data, followers: Number((countRes.data as { followers: number }[] | null)?.[0]?.followers ?? 0), ranked: sort === "rank" && l.numbers && l.review_state !== "unchecked", failed,
    /** Its maker put it in an order, without numbers. */ ownOrder: !l.numbers, /** Photos of its maker, by thing. */ photos: Object.keys(photos).length ? photos : null, /** The photo its maker chose for on top. */ cover: ((photoRes.data ?? []) as { id: number; storage_path: string }[]).find((p) => p.id === l.cover_id)?.storage_path ?? null, /** With large photos: it has what that needs, or missed it for less than a week. */ guide: l.guide && (!l.short_since || Date.now() - Date.parse(l.short_since) < 7 * 86400e3), paid: l.paid, /** Things its maker still has to say which one they are. */ which: ((whichRes.data ?? []) as { entity_id: number }[]).map((r) => s(r.entity_id)),
    // The line about things that were ticked already: once, when you follow the list.
    through: pg.through ?? 0, explainThrough: !!follow && !explainedRes.data,
    /** Made by computer, and nobody of ours looked at it yet. */ unchecked: l.review_state === "unchecked",
    /** Short enough for a copy with everything on it (my_copy_list). */ copyable: base.total <= 5000, /** On a list of artists: how many concerts. */ concerts: catKey === "artist" ? pg.visits ?? 0 : 0, rows: list, yoursFirst, /** The whole of a catalogue, which never says how large it is. */ catalogue: l.yours_first && !wanted && !opts.fact || large, /** How many more there are to find by name, on a catalogue that has them. */ names: await names, /** A place that is missing can be added to it. */ takesMissing: !!l.takes_missing || (byItsName(l.catalogues?.entity_types?.primitive) && l.yours_first), done, total, matched, cut, long, map, more, /** The first row of this page, on a very long list. */ from: opts.from ?? 0,
    /** Nearest first: the city it goes by for now, and what the page asks again once the phone says where it is. */
    near: sort === "near" && !failed ? {
      city: spot?.name ?? null,
      ask: { listId: s(l.id), part: part?.id ?? alone?.id ?? null, filter, q, fact: byFact.p_fact ?? null, limit, from: opts.from ?? 0, long: base.total > VERY_LONG && !byFact.p_fact, ...(runs && { runs }) } satisfies NearAsk,
    } : null,
    same: await same, sort, sorts, filter, q: opts.q ?? "", part, partChoices, topLists, inside, /** The bigger list it stands in. */ partOf: l.part_of, /** The type asked for is a list by itself: its address. */ leadsTo: counted?.facts.flatMap((f) => f.values.map((v) => (`${f.key}:${v.value}` === fact ? v.list : null))).find(Boolean) ?? null, onHome: pillsOnHome, hasPills, /** Still on their way, when asked for with `soon`. */ soon: { map: mapSoon ? readMap() : null, pills: pillsSoon ? readPills() : null, /** The ones that are left, when that is few. */ few: nearly ? readFew() : null, /** What to go on with. */ next: finished && left <= 0 && looking ? readNext() : null }, /** Everything on it done, now or before something came after. */ finished, badge, /** Written down already, so its pop-up has been. */ settled: !!badge && badge.had >= count.total, count, toGo: left, /** How many are closed and not done. */ shut: pg.shut ?? 0, fact, factParts, typeName: type?.name ?? null, typeId: type?.id ?? null, topTypes, onScreen, /** The part on screen stands here as a list of its own. */ own: ownPage ? onScreen : null, /** Of the whole list, also when you look at a part. */ allDone, allTotal,
    mark: markOf(l), rule,
    about: {
      line: l.owner_id || !l.description ? null : l.description, unchecked: l.review_state === "unchecked",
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
  kind: "photo" | "outline" | "shape"; storage_path: string | null; sizes: number[]; format: "webp" | "jpg";
  svg_path: string | null; svg_viewbox: string | null;
  source: string; /** Empty, like the licence, for a photo uploaded in the back-end. */ source_url: string | null; title: string | null; author: string | null;
  licence: string | null; licence_url: string | null; changes: string | null;
  /** Where the photo's subject sits, 0 to 1 from the left and top; the crop keeps it in view. */
  focus_x: number | null; focus_y: number | null;
};

export type EntityLog = {
  id: string; status: string; occurred_on: string | null; rating: number | null;
  year: number | null; month: number | null; day: number | null;
  note: string; private: boolean; mode: string; fields: Record<string, unknown>; companions: string[]; price: Price | null; createdAt: string;
};

/** What readLog() needs of a row in `logs`. */
export const LOG_COLS = "id,status,occurred_on,occurred_precision,rating,note,visibility,mode,fields,created_at,log_companions(companion_name),log_prices(amount,currency)";
export function readLog(x: Record<string, unknown>): EntityLog {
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
    price: priceOf(x.log_prices),
    createdAt: x.created_at as string,
  };
}

export type OwnPhoto = { id: string; /** Null for a photo of something spotted, which is no log. */ logId: string | null; path: string; url: string };

/** Something spotted, or a track driven on, with what was filled in: as a log, though it is none. Null: not ticked. Undefined: it didn't load. */
export async function readWay(supabase: Awaited<ReturnType<typeof createClient>>, id: string, way: Way): Promise<{ thing: string; log: EntityLog; photos: { id: string; path: string }[] } | null | undefined> {
  const { data, error } = await supabase.rpc("my_way_tick", { p_entity: Number(id), p_way: way });
  if (error) return undefined;
  const w = data as (Record<string, unknown> & { thing: string; photos: { id: string; path: string }[] }) | null;
  return w && { thing: w.thing, photos: w.photos, log: readLog({ ...w, id: way, status: "logged", visibility: "friends" }) };
}

export type FieldDef = {
  key: string; label: string; input: string; placement: "first" | "button";
  options: unknown[]; position: number;
  /** Answers to pick from: those of this thing first, then of its category. */ choices: Choice[];
  /** People may type another answer. */ own: boolean; /** We look at those, so others can pick them too. */ checked: boolean; /** More can be found among other things. */ shared: boolean;
  /** Of a time: a lap over a minute, a race of ten hours. */ long?: boolean;
};

/** What is asked about something people added themselves, which has no category of its own to say it. */
export const OWN_ASKS = ["photos", "companions", "note"].map((k, i) => ({ field_key: k, placement: "button", position: 90 + i, label_override: null, options_override: null }));

const NO_CHOICES = { choices: [] as Choice[], own: false, checked: false, shared: false };

/** The questions of a log form: the first switch for a field counts. `attributes` and `added` hold the answers of one thing. */
export function formFields(switches: FieldSwitch[], defs: FieldBase["defs"], attributes: Record<string, unknown> = {}, added: AddedChoice[] = []): FieldDef[] {
  const defMap = new Map(defs.map((d) => [d.key, d]));
  const fields = new Map<string, FieldDef>();
  for (const f of switches) {
    const d = defMap.get(f.field_key);
    if (!d || fields.has(f.field_key)) continue;
    const options = f.options_override ?? d.options ?? [], here = added.filter((c) => c.field === f.field_key);
    fields.set(f.field_key, {
      key: f.field_key, label: f.label_override ?? d.label, input: d.input_type,
      placement: f.placement === "first" ? "first" : "button",
      options, position: f.position, own: !!d.own_answer, checked: d.checked !== false, shared: !!d.shared_choices,
      choices: withAlso(uniqueChoices([
        ...readChoices(d.choices_from ? attributes[d.choices_from] : null),
        ...readChoices(here.filter((c) => !c.typed)), ...readChoices(options),
      ]), here),
    });
  }
  if (!fields.has("status")) fields.set("status", { key: "status", label: "Status", input: "select", placement: "first", options: [], ...NO_CHOICES, position: 0 });
  if (!fields.has("date")) fields.set("date", { key: "date", label: "When", input: "date", placement: "first", options: [], ...NO_CHOICES, position: 1 });
  if (!fields.has("visibility")) fields.set("visibility", { key: "visibility", label: "Private", input: "toggle", placement: "button", options: [], ...NO_CHOICES, position: 99 });
  return [...fields.values()].sort((a, b) => a.position - b.position);
}

/** The thing itself. Shared by the page and its title. */
const getThing = cache(async (id: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("entities")
    .select("id,canonical_name,slug,summary,attributes,status,created_by,geog,entity_type_id,entity_types(key,name,repeatable,status_labels)")
    .eq("id", id).maybeSingle();
  return data;
});
export async function getThingName(id: string): Promise<string | null> {
  return ((await getThing(id))?.canonical_name as string | undefined) ?? null;
}

/** Lists you follow only parts of, by list id: the parts you follow and your count of them, when this thing is in one. */
async function followedParts(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, id: string, lists: number[]) {
  const [{ data: chosen }, { data: at }, { data: counts }] = await Promise.all([
    supabase.rpc("my_chosen_parts", { p_lists: lists }),
    supabase.from("list_member_places").select("list_id,place_id").eq("entity_id", id).in("list_id", lists),
    supabase.rpc("my_followed_progress"),
  ]);
  const places = new Set(((at ?? []) as { list_id: number; place_id: number }[]).map((r) => `${r.list_id} ${r.place_id}`));
  const names = new Map<string, ChosenRow[]>();
  const all = (chosen ?? []) as ChosenRow[];
  const inside = new Set(all.flatMap((c) => (places.has(`${c.list_id} ${c.part_id}`) ? [c.list_id] : [])));
  for (const c of all) if (inside.has(c.list_id)) names.set(s(c.list_id), [...(names.get(s(c.list_id)) ?? []), c]);
  return new Map(((counts ?? []) as (Count & { list_id: number })[]).flatMap((r) => {
    const own = names.get(s(r.list_id));
    return own ? [[s(r.list_id), { parts: own, done: r.done, total: r.total }] as const] : [];
  }));
}

/** What a thing is, for the top of its page: asked for first, so its name and photo stand there while your own logs and counts are on their way. */
export const getThingHead = cache(async (id: string) => {
  const supabase = await createClient();
  const [e, { data: img }, { data: at }, { data: usesRow }, says] = await Promise.all([
    getThing(id),
    // The picture is read here only: one row by entity id, never in list or search queries.
    supabase.from("entity_images")
      .select("kind,storage_path,sizes,format,svg_path,svg_viewbox,source,source_url,title,author,licence,licence_url,changes,focus_x,focus_y")
      .eq("entity_id", id).maybeSingle(),
    // Through its parts too: a World Heritage Site with parts has no country of its own.
    supabase.rpc("thing_countries", { p_id: Number(id) }),
    // Only for venues; empty for anything else.
    supabase.rpc("venue_uses", { p_ids: [Number(id)] }),
    askSaid(supabase),
  ]);
  if (!e) return null;
  const type = (e as unknown as { entity_types: { key: string; name: string; repeatable: boolean; status_labels: Record<string, string> } }).entity_types;
  const attrs = (e.attributes ?? {}) as Record<string, unknown>, uses = ((usesRow ?? []) as { uses: string[] }[])[0]?.uses ?? [];
  return {
    e, type, attrs, uses, at: (at ?? []) as { name: string; code?: string }[],
    name: e.canonical_name as string, summary: (e.summary as string | null) ?? null, categoryKey: type?.key ?? null, categoryName: type?.name ?? null,
    closed: closedText(attrs.closed, attrs.reopens), look: type?.key === "stadium" ? venueLook(uses) : null, image: (img as EntityImage | null) ?? null,
    facts: [...withCountry(lineFor(type?.key ?? null, attrs, e.canonical_name as string), ((at ?? []) as { name: string }[]).map((c) => c.name)), ...sayer(says)(id, e.canonical_name as string)],
  };
});
export type ThingHead = Omit<NonNullable<Awaited<ReturnType<typeof getThingHead>>>, "e" | "type" | "attrs" | "uses" | "at">;

export const getEntity = cache(async (id: string) => {
  const supabase = await createClient();
  const user = await getUser();
  // Everything that needs only the id goes out at once; asking one after the other is what made this page slow.
  // Read at the end, so it goes out now, together with the rest.
  void getTotalRules();
  const none = Promise.resolve({ data: null });
  const [head, { data: on }, { data: f }, { data: logRows }, { data: t }, { data: told }, { data: added }, { data: friendRows }, { data: pastRows }] = await Promise.all([
    getThingHead(id),
    // Lists this thing counts for: it or something that contains it is on them.
    supabase.rpc("thing_list_reach", { p_id: Number(id) }),
    user ? supabase.from("list_follows").select("list_id,whole,way").eq("user_id", user.id) : none,
    user ? supabase.from("logs")
      .select(`${LOG_COLS},log_photos(id,storage_path,position)`)
      .eq("user_id", user.id).eq("entity_id", id)
      .order("occurred_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }) : none,
    user ? supabase.rpc("my_through", { p_entity_id: Number(id), p_limit: 1 }) : none,
    user ? supabase.from("tick_explained").select("subject_id").eq("user_id", user.id).eq("subject", "entity").eq("subject_id", id).maybeSingle() : none,
    user ? supabase.rpc("log_choices_of", { p_entity: Number(id) }) : none,
    user ? supabase.rpc("thing_friends", { p_id: Number(id) }) : none,
    supabase.rpc("thing_past", { p_id: Number(id) }),
  ]);
  if (!head) return null;
  const { e, type, attrs, uses, at } = head;
  const past = (pastRows ?? []) as ThingPast[];

  const reach = (on ?? []) as Reach[], listIds = reach.map((r) => r.list_id);
  const followed = new Set(((f ?? []) as { list_id: number }[]).map((r) => s(r.list_id)));
  const { mine: own, others: more, asks } = countsFor(reach, followed, type?.key ?? null, !!user);
  const shownIds = [...new Set([...own, ...more, ...asks].map((r) => r.list_id))];
  const inParts = ((f ?? []) as { list_id: number; whole: boolean }[]).flatMap((r) => (!r.whole && listIds.includes(r.list_id) ? [r.list_id] : []));
  const [{ data: listRecs }, prog, { data: listFields }, fieldBase, ruleOf] = await Promise.all([
    listIds.length ? supabase.from("lists").select(`${LIST_COLS},own:entity_types!lists_category_id_fkey(key)`).in("id", listIds) : Promise.resolve({ data: [] }),
    progressFor(shownIds),
    user && listIds.length
      ? supabase.from("list_log_fields").select("list_id,field_key,placement,position,label_override,options_override").in("list_id", listIds)
      : Promise.resolve({ data: [] }),
    shared(() => sharedFields(e.entity_type_id as number), () => readFields(supabase, e.entity_type_id as number)).catch((): FieldBase => ({ type: [], defs: [] })),
    getTotalRules(),
  ]);
  const recs = (listRecs ?? []) as unknown as (ListRec & { /** The category of the list, when it has one of its own. */ own: { key: string } | null })[];
  const ofParts = user && inParts.length ? await followedParts(supabase, user.id, id, inParts) : null;
  // Of a list you follow only parts: the parts this thing is in, or nothing.
  const pick = (some: Reach[]) => summarise(some.flatMap((r) => recs.find((l) => l.id === r.list_id) ?? []), prog, followed, ruleOf, waysOf(f));
  const lists = pick(own).flatMap((l) => {
    if (!ofParts || !inParts.includes(Number(l.id))) return [l];
    const part = ofParts.get(l.id);
    return part ? [{ ...l, name: followedName(l.name, part.parts), done: part.done, total: part.total }] : [];
  });
  const saidNo = asks.length ? await getSaidNo() : null;

  // Form = core fields + this category's switches + those of the lists you follow or made. Anyone can make a list,
  // so somebody else's never adds a question to your form.
  const formLists = new Set(recs.filter((l) => user && (l.owner_id === user.id || followed.has(s(l.id)))).map((l) => l.id));
  const { type: typeFields, defs } = fieldBase, sport = sportIn(attrs);
  /** Our lists of races, where a tick says they took part. */
  const asksTime = new Set(((listFields ?? []) as { list_id: number; field_key: string }[]).filter((x) => x.field_key === "finish_time").map((x) => x.list_id));
  const byYou = !!user && e.created_by === user.id && e.status !== "active";
  const ofLists = ((listFields ?? []) as (FieldSwitch & { list_id: number })[]).filter((x) => formLists.has(x.list_id));
  const asked = askRun(askSaw(formFields([...typeFields, ...ofLists, ...(byYou ? OWN_ASKS : [])], defs, (e.attributes ?? {}) as Record<string, unknown>, (added ?? fieldBase.added ?? []) as AddedChoice[]), uses), !!sport);

  let logs: EntityLog[] = [];
  let l0: Record<string, unknown>[] = [];
  if (user) {
    l0 = (logRows ?? []) as Record<string, unknown>[];
    logs = l0.map(readLog);
  }

  // Spotted, or driven on a track: only when you track that on a list with this thing on it. A car you drove, you have seen.
  const way = waysOf(((f ?? []) as { list_id: number; way: Way | null }[]).filter((x) => reach.some((r) => r.list_id === x.list_id && r.reach === 0))).values().next().value ?? null;
  const [wayOn, wayTick] = way ? await Promise.all([supabase.rpc("my_way_things", { p_way: way }).eq("entity_id", id).then((r) => !!r.data?.length), readWay(supabase, id, way)]) : [false, null];
  const fields = askTimes(asked, type?.key ?? null, { attributes: attrs, driven: way === "driven" && wayOn, filled: logs.some((l) => !!l.fields.lap_time) });

  // Your own photos: private bucket, so short-lived signed links, made in one call.
  let photos: OwnPhoto[] = [];
  if (user && (l0.length || wayTick?.photos.length)) {
    const rows = [...l0.flatMap((x) => ((x.log_photos as { id: number; storage_path: string; position: number }[] | null) ?? [])
      .map((p) => ({ id: s(p.id), logId: s(x.id), path: p.storage_path, position: p.position })))
      .sort((a, b) => a.position - b.position), ...(wayTick?.photos ?? []).map((p) => ({ ...p, logId: null }))];
    if (rows.length) {
      const { data: signed } = await supabase.storage.from("log-photos").createSignedUrls(rows.map((r) => r.path), 3600);
      photos = rows.flatMap((r, i) => (signed?.[i]?.signedUrl ? [{ id: r.id, logId: r.logId, path: r.path, url: signed[i].signedUrl }] : []));
    }
  }

  // Things people added are "draft" or "unchecked" until Pinpoint checked them; their maker may still change them.
  const mine = !!user && e.status !== "active" && (await supabase.rpc("is_my_thing", { p_id: e.id })).data === true;

  // Ticked through something else, and not told before on this page.
  let via: Via | null = null, through = false;
  if (user && !logs.some((l) => l.status === "logged")) {
    const r = t as { n: number; items: { name: string }[] } | null;
    through = !!r?.n;
    if (r?.n && !told) via = { name: r.items[0].name, n: r.n };
  }

  const spot = pointOf(e.geog), ran = logs.filter((l) => l.status === "logged");
  // Watched the London Marathon: that is nothing for Runs. Ran it: nothing for a list of events to watch.
  const didRun = sport && ran.length ? { took: ran.some((l) => !readSaw(l.fields.saw).includes(WATCHED)), watched: ran.some((l) => readSaw(l.fields.saw).includes(WATCHED)) } : null;
  const counts = (l: { id: string }) => {
    const r = didRun && recs.find((x) => s(x.id) === l.id);
    return !r || !!r.owner_id || r.catalogues?.entity_types?.key !== "event" || (asksTime.has(r.id) ? didRun.took : didRun.watched);
  };
  return {
    id: s(e.id), name: e.canonical_name as string, slug: e.slug as string, summary: (e.summary as string | null) ?? null,
    categoryKey: type?.key ?? null, categoryName: type?.name ?? null, repeatable: !!type?.repeatable,
    statusLabels: sport ? { logged: didRun && !didRun.took ? "Watched" : "Finished", wishlisted: sportOf(sport).want } : type?.status_labels ?? { logged: "Done", wishlisted: "For later" },
    currency: currencyOf(at[0]?.code),
    closed: head.closed,
    facts: head.facts,
    about: withPast(aboutFor(type?.key ?? null, attrs, e.canonical_name as string, usesText(uses)), past), look: head.look,
    /** Friends who logged it, or something in it. */
    friends: ((friendRows ?? []) as { username: string; name: string; avatar: string | null; rating: number | null }[])
      .map((p) => ({ username: p.username, name: p.name || p.username, photo: photoUrl(p.avatar), rating: p.rating })),
    image: head.image,
    fields,
    /** What it counts for, in order: the lists you follow and a few you could. */
    counts: inOrder([...lists.map((l) => ({ ...l, follows: true })), ...pick(more).map((l) => ({ ...l, follows: false }))].filter(counts)
      .map((l) => ({ ...l, why: wentInTime(past, l.id), under: recs.find((r) => s(r.id) === l.id)?.own?.key ?? null, reach: reach.find((r) => s(r.list_id) === l.id)?.reach ?? 0 }))),
    /** To offer right after logging. */
    asks: pick(asks.filter((r) => !saidNo?.has(r.list_id) && !recs.find((l) => l.id === r.list_id)?.quiet)).filter(counts).slice(0, 3).map(askOf),
    logs, photos, via, through, mine, signedIn: !!user, way: way && (wayOn || way !== "spotted" || !logs.some((l) => l.status === "logged")) ? { key: way, on: wayOn, log: wayTick?.log ?? null } : null,
    /** Where it is, with a still map around it. */
    spot, map: spot && placeMap(spot, logs.some((l) => l.status === "logged")),
  };
});

/** Lists to offer after logging something, with how many of each somebody has. */
export type AskList = { id: string; name: string; slug: string; categoryKey: string | null; look: ListLook; /** "1 of 8 finished". */ count: string };
const askOf = (l: ListSummary): AskList => ({ id: l.id, name: l.name, slug: l.slug, categoryKey: l.categoryKey, look: l.look, count: doneText(l, l.rule, countWord(l.categoryKey, l.word)) });

/** After closing the plus: one list to offer for what was logged there, the shortest with most of it. Null when it all counts on a list they follow. */
export async function getAskAfter(things: string[]): Promise<AskList | null> {
  const supabase = await createClient(), user = await getUser();
  if (!user || !things.length) return null;
  const [{ data: f }, saidNo, ...on] = await Promise.all([supabase.from("list_follows").select("list_id").eq("user_id", user.id), getSaidNo(), ...things.map((id) => supabase.rpc("thing_list_reach", { p_id: Number(id) }))]);
  const followed = new Set(((f ?? []) as { list_id: number }[]).map((r) => s(r.list_id)));
  const asks = on.flatMap(({ data }) => countsFor((data ?? []) as Reach[], followed, null, true).asks).filter((r) => !saidNo.has(r.list_id));
  const times = (id: number) => asks.filter((r) => r.list_id === id).length;
  const ids = [...new Set([...asks].sort((a, b) => times(b.list_id) - times(a.list_id) || a.total - b.total).map((r) => r.list_id))].slice(0, 5);
  if (!ids.length) return null;
  const [{ data: recs }, prog, ruleOf] = await Promise.all([supabase.from("lists").select(LIST_COLS).in("id", ids), progressFor(ids), getTotalRules()]);
  const all = summarise(((recs ?? []) as unknown as ListRec[]).filter((l) => !l.quiet), prog, followed, ruleOf);
  // Watched the London Marathon, or saw a concert in a stadium: that counts for one of the lists it is on, and only that one is offered.
  const best = ids.map((id) => all.find((l) => l.id === s(id))).find((l) => l && l.done > 0);
  return best ? askOf(best) : null;
}

/** The country closes the line of facts, unless one of them names it already. */
function withCountry(facts: string[], countries: string[]): string[] {
  if (countries.length > 3) return [...facts, `${countries.length} countries`];
  const extra = countries.filter((c) => !facts.some((f) => f.split(", ").includes(c)));
  return extra.length ? [...facts, extra.join(", ")] : facts;
}

export type ExploreTab = "nearby" | "popular" | "friends";
export type ExploreList = ListSummary & { followers: number; featured: number | null; /** The bigger list it stands in, by id. */ partOf: string | null; /** Always shown, also inside another list. */ famous: boolean; /** Its first theme. */ theme: number | null; mine: boolean; /** Nothing on it has a spot on the map. */ flat: boolean; /** The category it shows under. */ under: string | null };
/** A part of one of our lists as a row of its own: what a big list has near you, or a part that people follow ("Ferrari cars"). */
export type PartRow = { id: string; partId: string; slug: string; name: string; /** The city, state or country the numbers are about; null for a type, whose name says it. */ place: string | null; /** It can be followed by itself, and you don’t yet. */ open: boolean; href: string; categoryKey: string | null; /** Of a smaller list of ours: the category it stands under. */ under?: string | null; /** Its own word beside a count. */ word?: string | null; look: ListLook; mark: Mark | null; way: Way | null; done: number; total: number };
export type PopularPart = PartRow & { followers: number; featured: null; theme: number | null };

/**
 * Explore: lists you don't follow yet, optionally inside one theme. One tab whole, or without a tab all three for the overview,
 * where the lists of the city you are in stand under Nearby only. Your counts are only asked for where they show: on the map
 * (its dots) and beside the lists you follow in a theme. A list you don't follow says how large it is.
 */
export async function getExplore(themeKey: string | null, tab: ExploreTab | null, map: boolean) {
  // Read at the end, so it goes out now, together with the rest.
  void getTotalRules();
  const [user, supabase] = [await getUser(), await createClient()];
  const [base, { data: f }, chosen, { data: reached }, { data: ownRecs }, { data: friendRows }, city] = await Promise.all([
    // Pinpoint's lists and lists people made for everyone.
    shared(sharedExplore, () => readExplore(supabase)).catch(() => NO_LISTS),
    user ? supabase.from("list_follows").select("list_id,way").eq("user_id", user.id) : Promise.resolve({ data: null }),
    myParts(),
    // Only the lists where something of yours counts.
    user && (map || themeKey) ? supabase.rpc("my_lists_reached") : Promise.resolve({ data: null }),
    // Your own, private ones too: read here, never from the cache everybody shares.
    user ? supabase.from("lists").select(EXPLORE_COLS).eq("owner_id", user.id).is("derived_from_entity_id", null) : Promise.resolve({ data: null }),
    user && (!tab || tab === "friends") ? supabase.rpc("my_friends_lists") : Promise.resolve({ data: null }),
    !tab || tab === "nearby" ? getNearCity() : null,
  ]);
  const own = (ownRecs ?? []) as unknown as ExploreRec[];
  const ownIds = new Set(own.map((r) => r.id));
  const [{ data: ownSizes }, { data: ownUnder }] = own.length
    ? await Promise.all([
      supabase.from("list_sizes").select("list_id,members").in("list_id", [...ownIds]),
      supabase.from("list_browse_themes").select("theme_id,list_id").in("list_id", [...ownIds]),
    ]) : [{ data: null }, { data: null }];
  const size = new Map((ownSizes ?? []).map((r) => [r.list_id as number, r.members as number]));
  const others = base.lists.filter((x) => !ownIds.has(x.rec.id));
  const all = [
    ...others.map((x) => ({ ...x, mine: false, under: base.under[x.rec.id] ?? [] })),
    ...own.map((rec) => ({
      rec, total: size.get(rec.id) ?? 0, followers: base.lists.find((x) => x.rec.id === rec.id)?.followers ?? 0, mine: true, flat: !!base.lists.find((x) => x.rec.id === rec.id)?.flat, quiet: false, catalogue: false, featured: null, partOf: null, famous: false,
      under: (ownUnder ?? []).filter((r) => r.list_id === rec.id).map((r) => r.theme_id as number),
    })),
  ];
  // Only themes that hold at least one list.
  const used = new Set(all.flatMap((x) => x.under));
  const themes = base.themes.filter((t) => used.has(t.id));
  const theme = themes.find((t) => t.key === themeKey) ?? null;
  // How many of your friends follow each list. Lists they hide are left out.
  const byFriends = new Map(((friendRows ?? []) as { list_id: number; friends: number }[]).map((r) => [s(r.list_id), Number(r.friends)]));

  const followed = new Set(((f ?? []) as { list_id: number }[]).map((r) => s(r.list_id)));
  const prog: Counts = new Map(((reached ?? []) as { list_id: number; done: number; total: number }[])
    .map((r) => [s(r.list_id), { done: r.done, total: r.total }]));
  // A theme shows all its lists, those you follow apart: a list that isn't there looks forgotten.
  // A small set across sports is only a badge, so it is here only for who follows it.
  const shown = all.filter((x) => (x.total > 0 || x.mine) && (!x.quiet || followed.has(s(x.rec.id))) && (theme ? x.under.includes(theme.id) : !followed.has(s(x.rec.id))));
  for (const { rec, total } of shown) if (!prog.has(s(rec.id))) prog.set(s(rec.id), { done: 0, total });
  const by = new Map(shown.map((x) => [s(x.rec.id), x]));
  const lists: ExploreList[] = summarise(shown.map((x) => x.rec), prog, followed, await getTotalRules(), waysOf(f))
    .map((l) => { const x = by.get(l.id), t = x?.rec.catalogues?.entity_types; return { ...l, followers: x?.followers ?? 0, featured: x?.featured ?? null, partOf: x?.partOf ?? null, famous: !!x?.famous, theme: x?.under[0] ?? null, mine: !!x?.mine, flat: !!x?.flat, under: t?.under?.key ?? t?.key ?? null }; });
  const rec = (l: ExploreList) => by.get(l.id)?.rec;
  lists.sort((a, b) =>
    // Lists about one city come after the others: they are for people who are there.
    b.followers - a.followers || Number(rec(b)?.is_official) - Number(rec(a)?.is_official) || Number(!!rec(a)?.city_id) - Number(!!rec(b)?.city_id) || a.total - b.total || a.name.localeCompare(b.name));
  const mineNow = lists.filter((l) => l.followed), open = lists.filter((l) => !l.followed);
  const here = open.filter((l) => !!city && s(rec(l)?.city_id) === city.id);
  const near = new Set(here.map((l) => l.id));
  const ownLists = new Set(all.filter((x) => city && s(x.rec.city_id) === city.id && x.total > 0).map((x) => x.rec.catalogues?.entity_types?.key));
  // A list inside a bigger one stands there. Under Popular only when it is famous or people really follow it; in a theme the page puts it below its list.
  const popular = open.filter((l) => !near.has(l.id) && (!l.partOf || l.famous || l.followers >= REAL_FOLLOWERS || (!!theme && !tab)));
  // A part that people follow by itself, and you don't, stands among the lists. With as many followers the whole list goes first.
  const popularParts: PopularPart[] = tab && tab !== "popular" ? [] : base.followed.flatMap((p) => {
    const x = all.find((y) => s(y.rec.id) === p.listId);
    return x && !chosen.has(`${p.listId}-${p.id}`) && p.members >= PART_MIN && (!theme || x.under.includes(theme.id)) ? [{ ...partOf(x.rec, p, p.members, 0, true), followers: p.followers, featured: null, theme: x.under[0] ?? null }] : [];
  });
  return {
    themes, theme, city, here,
    parts: city ? await cityParts(city.id, map, chosen, waysOf(f), all.filter((x) => (!theme || x.under.includes(theme.id))
      // An unchecked list makes way for the city's own list in that category, which was picked by hand.
      && !(x.rec.review_state === "unchecked" && ownLists.has(x.rec.catalogues?.entity_types?.key)))) : [],
    /** The parts you follow, as list-part. */ chosen,
    /** The lists of the theme you follow already. */ yours: theme ? mineNow : [],
    /** Lists, and parts that people follow by themselves. */
    popular: tab && tab !== "popular" ? [] : popularOrder<ExploreList | PopularPart>([...popular, ...popularParts].sort((a, b) => b.followers - a.followers)).slice(0, 200),
    friends: open.filter((l) => byFriends.has(l.id)).sort((a, b) => byFriends.get(b.id)! - byFriends.get(a.id)!),
  };
}

/** What our bigger lists have near a city (the city, else its state or country); `counts`: with your own count. Also for lists you follow: it is another look at them. */
async function cityParts(cityId: string, counts: boolean, chosen: Set<string>, ways: Ways, lists: { rec: ExploreRec; total: number; parts?: "all" | string[] | null }[]): Promise<PartRow[]> {
  const by = new Map(lists.map((x) => [x.rec.id, x.rec])), of = new Map(lists.map((x) => [x.rec.id, x]));
  // Where a city has no lists of its own, its museums stand in for them. So they come first, unless there are only a few.
  const first = (r: NearList) => Number(r.kind === "city" && by.get(r.list_id)?.review_state === "unchecked" && r.members >= 5);
  const rows = (await listsNear(cityId).catch(() => [])).filter((r) => by.has(r.list_id)).sort((a, b) => first(b) - first(a)).slice(0, 40);
  if (!rows.length) return [];
  const supabase = await createClient();
  const { data } = counts && await getUser()
    ? await supabase.rpc("my_parts_progress", { p_list_ids: rows.map((r) => r.list_id), p_part_ids: rows.map((r) => r.place_id) }) : { data: null };
  const done = new Map(((data ?? []) as { list_id: number; done: number }[]).map((r) => [r.list_id, r.done]));
  return rows.map((r) => partOf(by.get(r.list_id)!, { id: s(r.place_id), name: r.place }, r.members, done.get(r.list_id) ?? 0,
    canFollowPart(of.get(r.list_id)?.parts, r.kind, r.members, of.get(r.list_id)?.total ?? 0) && !chosen.has(`${r.list_id}-${r.place_id}`), ways.get(r.list_id)));
}
const partOf = (l: ExploreRec, p: Pick<PartRef, "id" | "name" | "fact" | "own">, total: number, done: number, open: boolean, way: Way | null = null): PartRow => ({
  id: s(l.id), partId: p.id, slug: l.slug, name: p.own ?? l.name, place: p.own ? null : p.name, open, href: listHref(l.slug, p), categoryKey: l.catalogues?.entity_types?.key ?? null,
  look: { icon: l.icon, hue: l.hue }, mark: markOf(l), word: l.tick_word, way, done, total,
});

/** The parts of lists you follow, as "list-part". */
const myParts = cache(async () => {
  const user = await getUser();
  if (!user) return new Set<string>();
  const { data } = await (await createClient()).from("list_part_choices").select("list_id,part_id").eq("user_id", user.id).eq("shown", true);
  return new Set((data ?? []).map((r) => `${r.list_id}-${r.part_id}`));
});

export type SearchHit = { id: string; name: string; slug: string; type: string; category: string; done: boolean; logged: boolean; country: string | null; /** The ski area of a resort: what it was found by. */ area?: string; /** What a tick on it is, on the lists you follow; null for the ordinary one. */ way: Way | null; /** A branch of a chain by the name people know it by. */ called?: { title: string; line: string | null } };
/** A list a search found, or a part of one. */
export type SearchList = {
  key: string; id: string; slug: string; name: string; /** What a part is called below its list ("World Cup"). */ short?: string; href: string; part: PartRef | null; /** Nothing on it has a spot on the map. */ flat: boolean;
  /** Where a whole list is, said when a part of it stands below. */
  scope?: Scope;
  /** The whole of a catalogue. */ catalogue?: boolean; /** The category it stands under. */ under?: string | null;
  categoryKey: string | null; look: ListLook; done: number; total: number; mark: Mark | null; word: string | null; way: Way | null; rule: TotalRule;
  /** You follow this list, or this part of it by itself. */ mine: boolean; /** Follow stands beside it: a place or a brand has that on its own page only (Alex, 2 Jan 2027). */ can: boolean;
};
/** One subject of a search: the bigger list, always first, and its parts. shown: how many of those stand there before a tap. */
export type SearchGroup = { lead: SearchList; parts: SearchList[]; shown: number; };

/** Before you type: the categories that have lists, most things first. The same for everybody. */
export async function getSearchStart(categoryKey: string | null) {
  const base = await shared(sharedExplore, async () => readExplore(await createClient())).catch(() => NO_LISTS);
  const under = (rec: ExploreBase["lists"][number]["rec"]) => rec.catalogues?.entity_types?.under?.key ?? rec.catalogues?.entity_types?.key;
  const by = new Map<string, number>();
  for (const { rec, total } of base.lists) {
    const k = under(rec);
    if (asCategory(k) && k && rec.is_official && total) by.set(k, (by.get(k) ?? 0) + total);
  }
  return {
    categories: [...by].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n })),
    lists: categoryKey ? base.lists.filter((x) => x.total > 0 && (under(x.rec) === categoryKey || x.rec.catalogues?.entity_types?.key === categoryKey)).slice(0, 200)
      .map(({ rec, total }) => ({ id: s(rec.id), name: rec.name, slug: rec.slug, categoryKey: rec.catalogues!.entity_types!.key, look: { icon: rec.icon, hue: rec.hue }, mark: markOf(rec), total })) : [],
  };
}

/** What is on the lists of a category that no thing has: sports venues for Football. Other kinds show under it themselves (airports under Transport). */
async function kindUnder(key: string): Promise<string> {
  const base = await shared(sharedExplore, async () => readExplore(await createClient())).catch(() => NO_LISTS);
  const kinds = new Set(base.lists.flatMap(({ rec }) => { const t = rec.catalogues?.entity_types; return t?.under?.key === key ? [t.key] : []; }));
  return kinds.has("stadium") ? "stadium" : key;
}

/** Everybody's lists with the words they are found by. */
const wordyLists = cache(async () => {
  const base = await shared(sharedExplore, async () => readExplore(await createClient())).catch(() => NO_LISTS);
  const theme = new Map(base.themes.map((t) => [t.id, t.name]));
  // Its place in the first minutes, in the theme where it stands highest.
  const start = new Map<string, number>();
  for (const ids of Object.values(base.start)) ids.forEach((id, i) => start.set(id, Math.min(start.get(id) ?? i, i)));
  const lists = base.lists.filter((x) => x.total > 0).map(({ rec, words, total, flat, catalogue, parts, partOf, short, followers, quiet }) => ({
    partOf, short: short ?? null, followers, quiet: !!quiet, byPeople: !rec.is_official, start: start.get(s(rec.id)) ?? null,
    id: s(rec.id), name: rec.name, words, flat, catalogue, parts, slug: rec.slug, total, look: { icon: rec.icon, hue: rec.hue }, mark: markOf(rec), word: rec.tick_word, categoryKey: rec.catalogues?.entity_types?.key ?? null, under: rec.catalogues?.entity_types?.under?.key ?? null, cityId: rec.city_id ? s(rec.city_id) : null,
    keys: [rec.catalogues?.entity_types?.key, rec.catalogues?.entity_types?.under?.key].filter((k) => k != null),
    themes: (base.under[rec.id] ?? []).flatMap((t) => theme.get(t) ?? []), type: null as PartType | null,
  }));
  const by = new Map(lists.map((l) => [l.id, l]));
  // "Ferrari cars" is found like a list, under its own name and that of its list.
  const parts = base.types.flatMap((t) => {
    const l = by.get(t.listId);
    return l ? [{ ...l, name: t.own, words: [t.name, l.name, t.also].filter(Boolean).join(", "), part: t.name, also: t.also, total: t.members, catalogue: false, partOf: null, short: null, start: null, type: { listId: l.id, list: l.name, id: t.id, name: t.name, fact: t.fact, can: t.can } }] : [];
  });
  return { words: base.words, themes: base.themes, rules: base.searches, lists, parts, recs: new Map(base.lists.map((x) => [s(x.rec.id), x.rec])) };
});
/** What a part of a list by type is: "Ferrari" of Cars. */
export type PartType = { listId: string; list: string; id: string; name: string; fact: string; can: boolean };
const listIndex = cache(async () => { const w = await wordyLists(); return indexLists([...w.lists, ...w.parts], w.words); });
/** The same lists in the order a search shows them: src/lib/search-order.ts. */
const searchIndex = cache(async () => { const w = await wordyLists(); return prepare([...w.lists, ...w.parts], w.words); });
/** What a search gives somebody who is nowhere in particular, for the page Search of the back-end. */
export async function getSearchOrder(q: string) {
  const { rules } = await wordyLists();
  return orderLists(await searchIndex(), q, { rules });
}
/** A list as the search field knows it while somebody types. */
export type QuickList = Awaited<ReturnType<typeof wordyLists>>["lists"][number] & { part?: string };
/** For the search field itself: it shows lists at once, before the database has answered. The first ones only, so a phone never loads thousands. */
export async function getQuickLists() {
  const { lists, parts, words, themes, rules } = await wordyLists();
  const used = new Set(lists.flatMap((l) => l.themes));
  return { lists: [...lists.slice(0, 400), ...parts.filter((p) => p.type?.can).slice(0, 200)] as QuickList[], words, rules, themes: themes.filter((t) => used.has(t.name)) };
}
/** What fits less well, behind "Show more". */
const MORE_LISTS = 12;
/** What a trip is called, which says nothing about what to see there. */
const TRIP = /\b(trip|travel|holiday|vacation|weekend|week|days?|visit|city ?trip|reis|vakantie|stedentrip|to|our|the|in|a|for|\d+)\b/gi;
/** The list of ours that fits the name of a new one best: ideas come from it. In a city only a list about that city will do. */
export async function getIdeaList(name: string, city: string | null): Promise<{ id: string; name: string; slug: string } | null> {
  const index = (await listIndex()).filter((x) => !x.l.type && x.l.mark !== "unapproved");
  const own = name.replace(/\b(my|our|mijn|onze|best|favou?rites?|beste|favoriete?)\b/gi, " ");
  if (!city) return (findLists(index, own)[0] ?? findLists(index, own, { loose: true, mistakes: false })[0])?.l ?? null;
  const there = index.filter((x) => x.l.cityId && x.l.name.includes(city)), rest = own.replace(new RegExp(city, "i"), " ");
  if (rest.replace(TRIP, " ").trim()) return findLists(there, rest)[0]?.l ?? null;
  return (there.find((x) => /attraction|sight|things to/i.test(x.l.name)) ?? there[0])?.l ?? null;
}

/** Search things (name or alias, accents ignored) and lists, by name and by what they are about. Category narrows the things. */
export async function search(q: string, categoryKey: string | null, /** Also say where the things are, for the map. */ spots = false) {
  const term = q.trim().slice(0, MOST_TYPED);
  if (term.length < 2) return { best: null, things: [] as SearchHit[], groups: [] as SearchGroup[], few: 0, lists: [] as SearchList[], categories: [] as string[], at: new Map<string, [number, number]>(), close: false, failed: false };
  const supabase = await createClient(), says = askSaid(supabase);
  const user = await getUser();
  const idsOf = ({ data }: { data: unknown }) => ((data ?? []) as (number | Record<string, number>)[]).map((x) => (typeof x === "number" ? x : Object.values(x)[0]));
  const listsById = async (listIds: number[]) => {
    if (!listIds.length) return { data: [] };
    const { data } = await supabase.from("lists").select(LIST_COLS).in("id", listIds);
    // Best match first, as the search gave them: a select has an order of its own.
    return { data: ((data ?? []) as unknown as ListRec[]).sort((a, b) => listIds.indexOf(a.id) - listIds.indexOf(b.id)) };
  };
  // No thing is "Football": then what is on the lists there, so sports venues.
  const inCategory = categoryKey && onlyLists(categoryKey) ? await kindUnder(categoryKey) : categoryKey;
  const [index, { rules, recs, lists: known }, cityId] = await Promise.all([searchIndex(), wordyLists(), getNearCity().then((c) => c?.id ?? null, () => null)]);
  const order = orderLists(index, term, { cityId, rules });
  const [exact, exactLists, { data: partHits }, { data: follows }, chosen] = await Promise.all([
    supabase.rpc("search_things", { p_q: spelled(term), p_category: inCategory, p_limit: 60 }).then(async (r) => {
      // Nothing called that: an address as a map gives it has more words than ours.
      if (r.error || r.data?.length) return r;
      const again = await firstTry(term, async (x) => {
        const next = await supabase.rpc("search_things", { p_q: x, p_category: inCategory, p_limit: 60 }), hits = ((next.data ?? []) as SearchHit[]).filter((h) => !otherHouse(x, h.name));
        return hits.length ? { ...next, data: hits } : null;
      });
      return again?.got ?? r;
    }),
    // Your own private lists are never among everybody's, so only the name finds them.
    supabase.rpc("search_lists", { p_q: term, p_limit: 6 }).then((r) => listsById(idsOf(r).filter((id) => !recs.has(s(id))))),
    supabase.rpc("search_list_parts", { p_q: term, p_limit: 6 }),
    user ? supabase.from("list_follows").select("list_id,whole,way").eq("user_id", user.id) : Promise.resolve({ data: [] }),
    myParts(),
  ]);
  // Nothing at all: look for names that come close, so a typing mistake still finds it.
  const close = !exact.error && !exact.data?.length && !exactLists.data?.length && !partHits?.length && !order.first.length;
  const loose = close ? findLists(await listIndex(), term, { cityId, loose: true }).slice(0, 3).map((x) => x.l) : [];
  const [{ data: like, error }, { data: privateRecs }] = close ? await Promise.all([
    supabase.rpc("search_close", { p_q: term, p_category: inCategory, p_limit: 8 }),
    supabase.rpc("search_close_lists", { p_q: term, p_limit: 3 }).then((r) => {
      const ids = idsOf(r);
      for (const id of ids) { const l = known.find((x) => x.id === s(id)); if (l && !loose.some((x) => x.id === l.id)) loose.push(l); }
      return listsById(ids.filter((id) => !recs.has(s(id))));
    }),
  ]) : [exact, exactLists];
  // A branch is called after its street or town, so only who seems to mean the chain gets one: "munros" isn't McDonald's at Munro Street.
  const typed = plainWords(term).split(" "), meansIt = (first: string) => typed.some((w) => comesClose(w, first) || (w.length > 2 && first.startsWith(w)));
  const all = close ? ((like ?? []) as SearchHit[]).filter((h) => !isBranch(h.type) || meansIt(plainWords(h.name).split(" ")[0])) : like;
  const ways = waysOf(follows), lists = new Map(known.map((l) => [l.id, l]));
  // Which lists and parts show, before any count is asked.
  type Part = { listId: string; id: string; name: string; kind: string; total: number; code: string | null; own?: string; fact?: string };
  type Plan = { listId: string; /** Only its place was typed ("amsterdam"): one row about that part. */ only?: Part; /** The list itself was found too. */ itself: boolean; parts: (Part | string)[]; meant: number };
  const asPart = (l: (typeof known)[number] | (typeof order.first)[number]["lead"]): Part | string => (l.type ? { listId: l.type.listId, id: l.type.id, name: l.type.name, kind: "type", total: l.total, code: null, own: l.name, fact: l.type.fact } : l.id);
  const planOf = (g: (typeof order.first)[number]): Plan => ({ listId: g.lead.id, itself: !!g.hit, parts: g.parts.map((p) => asPart(p.l)), meant: g.meant });
  const fitting = order.first.map(planOf), rest = order.later.map(planOf);
  for (const l of loose) {
    const p = asPart(l);
    if (typeof p === "string") fitting.push({ listId: p, itself: true, parts: [], meant: 0 }); else fitting.push({ listId: p.listId, itself: false, parts: [p], meant: 1 });
  }
  // Parts found by their place ("museums paris"). A list about a city has no part there of its own: "Top museums in Amsterdam" is whole.
  for (const p of (partHits ?? []) as { list_id: number; part_id: number; name: string; part_type: string; code: string | null; members: number }[]) {
    const listId = s(p.list_id), l = lists.get(listId), part: Part = { listId, id: s(p.part_id), name: p.name, kind: p.part_type, total: p.members, code: p.code };
    if (!l || l.cityId === part.id) continue;
    const g = fitting.find((x) => x.listId === listId && !x.only);
    if (g) { g.parts.unshift(part); g.meant++; continue; }
    // Nothing but the place was typed: the list with its place is one row.
    const place = new Set(fold(p.name).split(" ")), more = fold(term).split(" ").filter((w) => !["in", "the", "of"].includes(w) && ![...place].some((x) => x.startsWith(w)));
    fitting.push(more.length ? { listId, itself: false, parts: [part], meant: 1 } : { listId, only: part, itself: false, parts: [], meant: 0 });
  }
  const plans = [...fitting, ...rest].slice(0, SUBJECTS + MORE_LISTS);
  // What a list has near you ("Zoos" in Washington), after the parts that were meant.
  if (cityId && plans.some((g) => g.itself)) for (const n of await listsNear(cityId).catch(() => [])) {
    const g = plans.find((x) => x.itself && x.listId === s(n.list_id)), l = lists.get(s(n.list_id));
    if (!g || !l || n.members < PART_MIN || n.members >= l.total || (n.kind === "city" && l.cityId === cityId) || g.parts.some((p) => typeof p !== "string" && p.id === s(n.place_id))) continue;
    g.parts.splice(g.meant, 0, { listId: l.id, id: s(n.place_id), name: n.place, kind: n.kind, total: n.members, code: null });
  }
  const places = plans.flatMap((g) => [...(g.only ? [g.only] : []), ...g.parts.filter((p) => typeof p !== "string")]).filter((p) => p.kind !== "type");
  const followed = new Set(((follows ?? []) as { list_id: number }[]).map((f) => s(f.list_id)));
  const used = [...new Set(plans.flatMap((g) => [g.listId, ...g.parts.filter((p) => typeof p === "string")]))].filter((id) => spots || followed.has(id)).map(Number);
  const partsUsed = plans.flatMap((g) => [...(g.only ? [g.only] : []), ...g.parts.filter((p) => typeof p !== "string")]).filter((p) => spots || chosen.has(`${p.listId}-${p.id}`));
  const own0 = (privateRecs ?? []) as unknown as ListRec[];
  // Your own logs of these hits only: all of them would stop at 1,000 rows.
  const ids = ((all ?? []) as { id: string; done: boolean }[]).filter((h) => h.done).map((h) => Number(h.id));
  const nothing = Promise.resolve({ data: [] });
  // The first hits whose name has these words: one of them can be "the best one".
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const words = plain(term).split(/\s+/);
  const near = ((all ?? []) as SearchHit[]).slice(0, 20).filter((h) => words.every((w) => plain(h.name).includes(w)));
  const mineToo = ((follows ?? []) as { list_id: number }[]).map((r) => r.list_id);
  const branches = ((all ?? []) as SearchHit[]).filter((h) => isBranch(h.type)).map((h) => Number(h.id));
  const [{ data: mine }, prog, { data: partProg }, { data: onMine }, ruleOf, { data: branchFacts }, flagged, scopes] = await Promise.all([
    user && ids.length ? supabase.from("logs").select("entity_id").eq("user_id", user.id).eq("status", "logged").in("entity_id", ids) : nothing,
    // Only what you follow shows a count of yours; the sizes are known already.
    progressFor([...used, ...own0.map((r) => r.id)]),
    partsUsed.length ? supabase.rpc("my_parts_progress", { p_list_ids: partsUsed.map((p) => Number(p.listId)), p_part_ids: partsUsed.map((p) => Number(p.id)) }) : nothing,
    near.length && mineToo.length
      ? supabase.from("list_members").select("entity_id").in("entity_id", near.map((h) => Number(h.id))).in("list_id", mineToo).eq("excluded", false) : nothing,
    getTotalRules(),
    branches.length ? supabase.from("entities").select("id,attributes").in("id", branches) : nothing,
    // A state or a city shows the flag of its country.
    withFlags(supabase, places),
    scopesOf(supabase, plans.filter((g) => !g.only).map((g) => ({ id: Number(g.listId), total: lists.get(g.listId)?.total ?? 0, parts: g.parts.flatMap((p) => (typeof p !== "string" && p.kind !== "type" ? [Number(p.id)] : [])) }))),
  ]);
  const facts = new Map(((branchFacts ?? []) as { id: number; attributes: Record<string, unknown> | null }[]).map((e) => [s(e.id), e.attributes]));
  const own = new Set(((mine ?? []) as { entity_id: number }[]).map((r) => s(r.entity_id)));
  // Something that is only on lists where you track spotted (or driven, on a track) is ticked as that, as behind the plus.
  const onWay = new Map<string, Way | null>(), ticked = new Set<string>();
  if (ways.size && all?.length) {
    const kinds = [...new Set(ways.values())];
    const [{ data: on }, ...sets] = await Promise.all([
      supabase.from("list_members").select("entity_id,list_id").in("entity_id", (all as { id: string }[]).map((h) => Number(h.id))).in("list_id", mineToo).eq("excluded", false),
      ...kinds.map((k) => supabase.rpc("my_way_things", { p_way: k }).in("entity_id", (all as { id: string }[]).map((h) => Number(h.id)))),
    ]);
    for (const r of on ?? []) onWay.set(s(r.entity_id), onWay.get(s(r.entity_id)) === null ? null : ways.get(r.list_id as number) ?? null);
    sets.forEach(({ data }, i) => { for (const r of (data ?? []) as { entity_id: number }[]) ticked.add(`${kinds[i]} ${r.entity_id}`); });
  }
  const areas = (await says).facts ?? {};
  const hits = ((all ?? []) as Omit<SearchHit, "logged" | "way">[]).map((h) => {
    const way = onWay.get(h.id) ?? null, logged = way ? ticked.has(`${way} ${h.id}`) : own.has(h.id);
    const called = branchCalled(h.type, h.name, facts.get(h.id));
    return { ...h, ...(called && { called }), way, logged, done: way === "driven" ? logged : h.done || logged, ...(areas[h.id] && { area: areas[h.id].join(", ") }) };
  });
  // Chips: the categories found, most hits first.
  const counts = new Map<string, number>();
  for (const h of hits) counts.set(h.category, (counts.get(h.category) ?? 0) + 1);
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const codes = new Map(flagged.map((p) => [p.id, p.code]));
  const partCounts = new Map(((partProg ?? []) as { list_id: number; part_id: number; done: number; total: number }[]).map((r) => [`${r.list_id}-${r.part_id}`, r]));
  const wholly = new Set(((follows ?? []) as { list_id: number; whole: boolean }[]).filter((f) => f.whole).map((f) => s(f.list_id)));
  const listRow = (id: string): SearchList | null => {
    const l = lists.get(id), rec = recs.get(id);
    return l && rec ? {
      key: id, id, slug: l.slug, name: l.name, short: l.short ?? insideName(l.name), href: listHref(l.slug), part: null, flat: l.flat, scope: scopes.get(Number(id)), catalogue: l.catalogue, under: l.under, categoryKey: l.categoryKey, look: l.look, mark: l.mark,
      done: 0, total: l.total, ...prog.get(id), word: ways.get(Number(id)) ?? l.word, way: ways.get(Number(id)) ?? null, rule: ruleOf(rec), mine: wholly.has(id), can: true,
    } : null;
  };
  const partRow = (p: Part): SearchList | null => {
    const l = listRow(p.listId), key = `${p.listId}-${p.id}`, c = partCounts.get(key);
    return l && { ...l, key, name: p.own ?? l.name, short: p.own ?? `In ${inWords(p.name)}`, href: listHref(l.slug, { id: p.id, fact: p.fact }), flat: l.flat, scope: undefined, catalogue: false, part: { id: p.id, name: p.name, code: codes.get(p.id) ?? p.code, fact: p.fact, own: p.own },
      done: c?.done ?? 0, total: c?.total ?? p.total, mine: chosen.has(key), can: false };
  };
  const some = <T,>(x: T | null): T[] => (x ? [x] : []);
  const groups: SearchGroup[] = [
    ...summarise(own0, prog, new Set(), ruleOf, ways).filter((l) => l.total > 0).map((l) => ({ lead: { ...l, key: l.id, flat: false, href: listHref(l.slug), part: null, mine: wholly.has(l.id), can: true }, parts: [], shown: 0 })),
    ...plans.flatMap((g): SearchGroup[] => some(g.only ? partRow(g.only) : listRow(g.listId)).map((lead) => {
      const parts = g.parts.flatMap((p) => some(typeof p === "string" ? listRow(p) : partRow(p)));
      return { lead, parts, shown: Math.min(g.meant, parts.length) };
    })),
  ].map((g, i) => ({ ...g, shown: partsShown(i, g.parts.length, g.shown) }));
  /** How many subjects show at once; the others stand behind "Show more". */
  const few = Math.min(SUBJECTS, groups.length, own0.length + Math.min(fitting.length, plans.length));
  // What stands on a list you follow counts as best, then a name that is or starts with what you typed.
  const followedHits = new Set(((onMine ?? []) as { entity_id: number }[]).map((r) => s(r.entity_id)));
  const top = near.find((h) => plain(h.name) === plain(term)) ?? near.find((h) => followedHits.has(h.id)) ?? near.find((h) => plain(h.name).startsWith(plain(term)));
  // Somebody who types the name of a list wants the list.
  const at = new Map<string, [number, number]>();
  if (spots && hits.length) {
    const { data } = await supabase.from("entities").select("id,lat,lng").in("id", hits.slice(0, 41).map((h) => Number(h.id))).not("lat", "is", null);
    for (const e of data ?? []) at.set(s(e.id), [e.lng as number, e.lat as number]);
  }
  const wantsList = (groups.some((g) => [g.lead, ...g.parts].some((l) => plain(l.name).startsWith(plain(term)))) || order.first.some((g) => [g.hit, ...g.parts].some((h) => h && h.tier >= 3))) && !(top && plain(top.name) === plain(term));
  const best = (!wantsList && hits.find((h) => h.id === top?.id)) || null;
  return {
    best, things: hits.filter((h) => h.id !== best?.id).slice(0, 40),
    /** A list with its parts, best first; `few` of them show at once. */ groups, few,
    /** The same one after the other, as far as they show: for the map. */
    lists: groups.slice(0, few).flatMap((g) => [g.lead, ...g.parts.slice(0, g.shown)]),
    categories, at,
    /** Nothing has these words: what is here only comes close. */
    close: close && hits.length + groups.length > 0,
    failed: !!error,
  };
}
