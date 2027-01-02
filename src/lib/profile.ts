import "server-only";
import { cache } from "react";
import { getMyPlace, type Audience } from "@/lib/nearby";
import { createClient } from "@/lib/supabase/server";
import { countWord, type ListLook } from "@/lib/categories";
import { followedName } from "@/lib/list-parts";
import { factsOf, getFollowedLists, getMyProfile, getTotalRules, getRatingOutOf, getUser, type AskList } from "@/lib/data";
import { branchOut } from "@/lib/missing-words";
import { photoUrl } from "@/lib/images";
import { todayHere } from "@/lib/today";
import type { Fact, PinnedFact, RawFacts } from "@/lib/list-facts";
import { doneText, isFinished, type TotalRule } from "@/lib/total";
import { partsOf, type Been, type Layout } from "@/lib/profile-layout";
import { friendsGet, othersGet, type FriendsGet, type OthersGet } from "@/lib/who-sees";

export const MAX_PINS = 8;

type RawPin = { id: string; name: string; slug: string; category: string | null; icon: string | null; hue: string | null; raw: RawFacts };
const onList = (f: Fact, r: RawPin): PinnedFact => ({ ...f, list: { id: r.id, name: r.name, slug: r.slug, categoryKey: r.category, look: { icon: r.icon, hue: r.hue } } });

/** The facts somebody pinned. A fact without an answer any more is left out. Nothing when it can't be read. */
export const getPinnedFacts = cache(async (username: string, /** As others see them, also when they are yours. */ others = false): Promise<PinnedFact[]> => {
  const [{ data }, outOf] = await Promise.all([(await createClient()).rpc("profile_facts", { p_username: username, p_as_others: others }), getRatingOutOf()]);
  return ((data ?? []) as (RawPin & { fact: string })[]).flatMap((r) => {
    const f = factsOf(r.raw, r.category, outOf).find((x) => x.key === r.fact);
    return f ? [onList(f, r)] : [];
  });
});

/** The stats of these lists that may stand on your profile, the ones to suggest first in front: one per list, a kind you don't have yet where it can. */
export async function getStatIdeas(listIds: string[], pinned: string[]): Promise<PinnedFact[]> {
  const [{ data, error }, outOf] = await Promise.all([(await createClient()).rpc("my_stat_ideas", { p_list_ids: listIds.map(Number) }), getRatingOutOf()]);
  if (error) throw new Error("Your stats did not load.");
  const lists = ((data ?? []) as RawPin[]).map((r) => factsOf(r.raw, r.category, outOf).filter((f) => !f.own).map((f) => onList(f, r)));
  const seen = new Set(pinned);
  const first = lists.flatMap((fs) => { const f = fs.find((x) => !seen.has(x.key)) ?? fs[0]; if (f) seen.add(f.key); return f ?? []; });
  return [...first, ...lists.flat().filter((f) => !first.includes(f))];
}

export type FriendState = "none" | "asked" | "asks_you" | "friends";

export type ProfileList = {
  id: string; name: string; slug: string; categoryKey: string | null; look: ListLook; /** Beside the count, see ListSummary. */ word: string | null; done: number; total: number; /** Finished once, see Counted. */ holds?: boolean; /** On a list with new ones every year: finished up to this one. */ year?: number | null; /** When it shows a total. */ rule: TotalRule;
  pin: number | null; hidden: boolean;
  /** Only on someone else's page: you follow this list as well. */
  yours: boolean;
  /** Only on your own: false for a private list, which others don't see. */
  open?: boolean;
  /** Only on your own: the badge of this list was offered and the message closed. */
  badgeAsked?: boolean;
};
/** A list with its switch "Others see it". */
export type HideList = Pick<ProfileList, "id" | "name" | "categoryKey" | "look" | "hidden">;
export type Diary = {
  /** Different things, before any filter. */
  things: number; matched: number;
  categories: { key: string; n: number }[]; years: { year: number | null; n: number }[]; rows: DiaryRow[];
  /** Only for later: where the things are, before any filter. */
  countries: { code: string; name: string; n: number }[];
  failed: boolean;
};
export type DiaryRow = {
  id: string; entityId: string; name: string; slug: string; type: string;
  year: number | null; /** "2026-11-01" */ day: string | null; prec: "day" | "month" | "year" | "unknown"; date: string | null; shortDate: string | null; place: string | null; rating: number | null; private: boolean;
};
export type Profile = {
  username: string; name: string; bio: string | null; mine: boolean;
  /** Others may see all lists. Your own page always shows them to you. */
  open: boolean;
  /** A friend who shows which things: a list of theirs can be compared. */
  ticks: boolean;
  /** Only on your own page: what you let friends and everybody else see. */
  sees: { friends: FriendsGet; others: OthersGet } | null;
  things: number; listCount: number; lists: ProfileList[];
  layout: Layout;
  /** Where they have been, when the map is on their profile and you may see it. */
  been: Been | null;
  /** Address of the photo in the round, or null for the letter. */
  photo: string | null; friends: number;
  /** On somebody else's: how many friends you share. */
  common: number;
  /** Where you two stand; on your own page always "none". */
  state: FriendState;
  /** Only on your own page: people waiting for your answer. */
  asks: number;
  /** Where somebody lives, if they show it to you. */
  place: { city: string | null; country: string | null; code: string | null } | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type RawLog = {
  id: string; entity: string; name: string; slug: string; type: string; street: string | null; place: string | null;
  day: string | null; prec: "day" | "month" | "year" | "unknown"; rating: number | null; private: boolean;
};
type Raw = Omit<Diary, "rows" | "failed"> & { rows: RawLog[] };

/** Your logs, newest first; "wishlisted" gives what you keep for later. */
export async function getDiary(opts: { status?: "logged" | "wishlisted"; category?: string | null; q?: string; country?: string | null; limit?: number } = {}): Promise<Diary> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_logs_page", {
    p_status: opts.status ?? "logged", p_category: opts.category ?? null, p_q: opts.q?.trim().slice(0, 80) || null, p_limit: opts.limit ?? 100,
    p_country: opts.country ?? null,
  });
  const raw = (data ?? { things: 0, matched: 0, categories: [], countries: [], years: [], rows: [] }) as Raw;
  return {
    ...raw, failed: !!error,
    rows: raw.rows.map((r) => {
      const [y, m, d] = (r.day ?? "").split("-").map(Number);
      const month = r.day && r.prec !== "year" ? MONTHS[m - 1] : null;
      const shortDate = month && (r.prec === "day" ? `${d} ${month}` : month);
      return {
        id: r.id, entityId: r.entity, name: branchOut(r.type, r.name, r.street), slug: r.slug, type: r.type,
        year: r.day ? y : null, day: r.day, prec: r.day ? r.prec : "unknown", date: r.day ? [shortDate, y].filter(Boolean).join(" ") : null, shortDate,
        place: r.place, rating: r.rating, private: r.private,
      };
    }),
  };
}

/** The top of your diary, on your own profile: more than shows, because a day with ten films is one line. Once per request: the number of things beside your name comes from it too. */
export const getDiaryTop = cache((): Promise<Diary> => getDiary({ limit: 100 }));

/** Only how much you keep for later. */
export const getLaterTop = cache((): Promise<Diary> => getDiary({ status: "wishlisted", limit: 0 }));

/** How you arranged your profile. */
const getMyLayout = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const { data } = await (await createClient()).from("profile_layouts").select("parts,lists,pins,map_for,pins_asked,friends_see").eq("user_id", user.id).maybeSingle();
  return data as { parts: string[] | null; lists: number[] | null; pins: string[] | null; map_for: Audience; pins_asked: boolean; friends_see: string } | null;
});

/** What your friends see of you. When it can’t be read it says the most they could. */
export const getFriendsGet = async (): Promise<FriendsGet> => friendsGet((await getMyLayout())?.friends_see);

/** Every country you ticked and how many cities, for your own map. */
export async function getMyBeen(): Promise<Been | null> {
  const { data } = await (await createClient()).rpc("my_been");
  return data as Been | null;
}

/** The lists you follow in the order of your profile, with your pins and which ones you hide from others. */
export async function getMyLists(): Promise<ProfileList[]> {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const [lists, layout, { data }] = await Promise.all([
    getFollowedLists(), getMyLayout(),
    supabase.from("user_list_settings").select("list_id,pin_position,progress_hidden,badge_asked").eq("user_id", user.id),
  ]);
  type Row = { list_id: number; pin_position: number | null; progress_hidden: boolean; badge_asked: boolean };
  const settings = new Map(((data ?? []) as Row[]).map((r) => [String(r.list_id), r]));
  const place = new Map((layout?.lists ?? []).map((id, i) => [String(id), i])), at = (l: { id: string }) => place.get(l.id) ?? place.size;
  return lists.sort((a, b) => at(a) - at(b)).map((l) => {
    const s = settings.get(l.id);
    return {
      id: l.id, name: followedName(l.name, l.parts), slug: l.slug, categoryKey: l.categoryKey, look: l.look, word: l.word, done: l.done, total: l.total, holds: l.holds, year: l.year, rule: l.rule,
      pin: s?.progress_hidden ? null : s?.pin_position ?? null,
      hidden: !!s?.progress_hidden, yours: false, open: l.open, badgeAsked: !!s?.badge_asked,
    };
  });
}

/** What you hide, or could hide, of yourself: the lists you follow, then the ones you hid without following them. */
export async function getListsToHide(): Promise<HideList[]> {
  const user = await getUser();
  if (!user) return [];
  const [mine, { data }] = await Promise.all([getMyLists(), (await createClient()).from("user_list_settings")
    .select("lists(id,name,icon,hue,catalogues(entity_types(key)))").eq("user_id", user.id).eq("progress_hidden", true)]);
  type Hid = { lists: { id: number; name: string; icon: string | null; hue: string | null; catalogues: { entity_types: { key: string } | null } | null } | null };
  const rest = ((data ?? []) as unknown as Hid[]).flatMap(({ lists: l }) => (l && !mine.some((m) => m.id === String(l.id)) ? [{ id: String(l.id), name: l.name, categoryKey: l.catalogues?.entity_types?.key ?? null, look: { icon: l.icon, hue: l.hue }, hidden: true }] : []));
  // Of your own private lists others see nothing anyway.
  return [...mine.filter((l) => l.open !== false).map(({ id, name, categoryKey, look, hidden }) => ({ id, name, categoryKey, look, hidden })), ...rest];
}

/** A profile by username. Someone else's holds only what they show: counts and pins, and their lists when they opened them. */
export const getProfile = cache(async (username: string): Promise<Profile | null> => {
  const me = await getMyProfile();
  if (me && me.username.toLowerCase() === username.toLowerCase()) {
    const [lists, diary, friends, place, layout, been] = await Promise.all([getMyLists(), getDiaryTop(), getMyFriends(), getMyPlace(), getMyLayout(),
      getMyLayout().then((l) => (l?.parts?.includes("map") ? getMyBeen() : null))]);
    return {
      username: me.username, name: me.display_name || me.username, bio: me.bio, mine: true, open: me.show_lists, ticks: false,
      layout: { parts: partsOf(layout?.parts), pins: layout?.pins ?? [], mapFor: layout?.map_for ?? "friends", pinsAsked: !!layout?.pins_asked }, sees: { friends: friendsGet(layout?.friends_see), others: othersGet(me) }, been, things: diary.things, listCount: lists.filter((l) => !l.hidden).length, lists,
      photo: photoUrl(me.avatar_url), friends: friends.friends.length, common: 0, state: "none", asks: friends.asks.length,
      place: place?.countryId || place?.cityId ? place : null,
    };
  }
  return getShownProfile(username);
});

/** A profile as its page shows it to others. `as`: your own, the way everybody or a friend sees it. Null when it is closed to you, and `username` may be an older one. */
export async function getShownProfile(username: string, as?: "public" | "friends"): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("profile_page", { p_username: username, ...(as && { p_as: as }) });
  if (error) throw new Error("The profile did not load.");
  if (!data) return null;
  const p = data as {
    username: string; name: string; bio: string | null; open: boolean; ticks?: boolean; things: number; lists: number; pin_order: string[] | null; parts: string[]; been: Been | null;
    avatar: string | null; friends: number; common: number; state: FriendState; place: Profile["place"];
    rows: { id: string; name: string; slug: string; category: string | null; icon: string | null; hue: string | null; word: string | null; pin: number | null; done: number; total: number; holds: boolean; year: number | null; yours: boolean; /** As its owner chose. */ show_total: boolean | null; /** They made this list. */ made: boolean; /** Only these parts are followed. */ parts?: string[] | null; /** The name of a type that is all they follow ("Ferrari cars"). */ own?: string | null }[];
  };
  return {
    username: p.username, name: p.name || p.username, bio: p.bio, mine: false, open: p.open, ticks: !!p.ticks, sees: null, layout: { parts: partsOf(p.parts), pins: p.pin_order ?? [], mapFor: "friends", pinsAsked: true }, been: p.been, things: p.things, listCount: p.lists,
    photo: photoUrl(p.avatar), friends: p.friends, common: p.common, state: p.state, asks: 0, place: p.place,
    lists: p.rows.map((r) => ({
      id: r.id, name: r.own ?? followedName(r.name, r.parts?.map((name, _, all) => ({ name, /* Several come without saying which are types, so they stand behind a comma. */ fact: all.length > 1 ? "?" : null }))), slug: r.slug, categoryKey: r.category, look: { icon: r.icon, hue: r.hue }, word: r.word, done: r.done, total: r.total, holds: r.holds, year: r.year,
      rule: { list: r.show_total, mine: null, made: r.made },
      pin: r.pin, hidden: false, yours: r.yours,
    })),
  };
}

/** The finished list whose badge to offer: not pinned, not hidden and not offered before. None when the row is full (`facts` are in it too). */
export function badgeToOffer(lists: ProfileList[], facts = 0): ProfileList | null {
  if (lists.filter((l) => l.pin != null).length + facts >= MAX_PINS) return null;
  return lists.find((l) => isFinished(l, l.rule) && l.pin == null && !l.hidden && !l.badgeAsked) ?? null;
}

export type Friend = { username: string; name: string; photo: string | null; page: boolean };

/** Your friends, and who is waiting for your answer. */
export const getMyFriends = cache(async (): Promise<{ asks: Friend[]; friends: Friend[]; failed: boolean }> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_friends");
  type Raw = { username: string; name: string; avatar: string | null; page: boolean };
  const d = (data ?? { asks: [], friends: [] }) as { asks: Raw[]; friends: Raw[] };
  const person = (p: Raw): Friend => ({ username: p.username, name: p.name || p.username, photo: photoUrl(p.avatar), page: p.page });
  return { asks: d.asks.map(person), friends: d.friends.map(person), failed: !!error };
});

/** Somebody you can ask: found by name, or a friend of your friends. `common`: how many friends you share. */
export type Known = { username: string; name: string; photo: string | null; state: FriendState; common: number };
type RawKnown = Omit<Known, "photo"> & { avatar: string | null };
const known = ({ avatar, ...p }: RawKnown): Known => ({ ...p, name: p.name || p.username, photo: photoUrl(avatar) });
/** Friends of your friends, without saying whose. Nothing when it can't be read. */
export async function getMayKnow(): Promise<Known[]> {
  const { data } = await (await createClient()).rpc("my_may_know");
  return ((data ?? []) as RawKnown[]).map(known);
}
/** People with an open profile, by the start of a word of their name or of their username. Null when it didn't load. */
export async function findPeople(q: string): Promise<Known[] | null> {
  const { data, error } = await (await createClient()).rpc("my_find_people", { p_q: q });
  return error ? null : ((data ?? []) as RawKnown[]).map(known);
}
export async function getCommonFriends(username: string): Promise<Friend[] | null> {
  const { data, error } = await (await createClient()).rpc("my_common_friends", { p_username: username });
  return error ? null : ((data ?? []) as { username: string; name: string; avatar: string | null; page: boolean }[]).map((p) => ({ username: p.username, name: p.name || p.username, photo: photoUrl(p.avatar), page: p.page }));
}
/** The code of your own invitation, made the first time. */
export async function getMyInvite(): Promise<string | null> {
  const { data } = await (await createClient()).rpc("my_invite");
  return data as string | null;
}
export type Inviter = { username: string; name: string; photo: string | null; mine: boolean; state: FriendState; /** Their page opens for you. */ open: boolean };
/** Who sent this invitation, also when their profile is closed. Null: no such link. */
export const getInviter = cache(async (code: string): Promise<Inviter | null> => {
  if (!/^[0-9a-f]{32}$/.test(code)) return null;
  const { data, error } = await (await createClient()).rpc("invited_by", { p_code: code });
  if (error) throw new Error("The invitation did not load.");
  if (!data) return null;
  const { avatar, ...p } = data as Omit<Inviter, "photo"> & { avatar: string | null };
  return { ...p, name: p.name || p.username, photo: photoUrl(avatar) };
});

/** Up to three of their lists that you don't follow yet, as rows to follow. The count is theirs. */
export const listsToFollow = (p: Profile): AskList[] => p.lists.filter((l) => !l.yours).slice(0, 3)
  .map((l) => ({ id: l.id, name: l.name, slug: l.slug, categoryKey: l.categoryKey, look: l.look, count: doneText(l, l.rule, countWord(l.categoryKey, l.word)) }));

export type CompareTab = "them" | "both" | "me";
export type Comparison = {
  list: string; slug: string; category: string | null; username: string; name: string; photo: string | null;
  total: number; rule: TotalRule; /** Of the list itself, see countWord(). */ word: string | null; them: number; both: number; me: number;
  rows: { id: string; name: string; slug: string; type: string; place: string | null }[];
};

/** One list, a friend and you. Null unless you are friends and they show the list. */
export async function getComparison(username: string, slug: string, tab: CompareTab, limit: number): Promise<Comparison | null> {
  const supabase = await createClient();
  const [{ data, error }, { data: list }, ruleOf] = await Promise.all([
    supabase.rpc("compare_list", { p_username: username, p_slug: slug, p_tab: tab, p_limit: limit }),
    supabase.from("lists").select("id,show_total,owner_id,tick_word").eq("slug", slug).maybeSingle(),
    getTotalRules(),
  ]);
  if (error) throw new Error("The comparison did not load.");
  if (!data) return null;
  const { avatar, rows, ...c } = data as Omit<Comparison, "photo" | "rows" | "rule" | "word"> & { avatar: string | null; rows: (Comparison["rows"][number] & { street: string | null })[] };
  return {
    ...c, word: list?.tick_word ?? null, rule: ruleOf(list ?? { id: 0, show_total: null, owner_id: null }), name: c.name || c.username, photo: photoUrl(avatar),
    rows: rows.map(({ street, ...r }) => ({ ...r, name: branchOut(r.type, r.name, street) })),
  };
}

export type ThisDay = { id: string; entityId: string; name: string; slug: string; type: string; years: number; rating: number | null; private: boolean };

/** What you did on this day in earlier years, newest first. Only logs with a whole date that are worth a memory (`memory_kind()`); nothing when it can't be read. */
export const getThisDay = cache(async (): Promise<ThisDay[]> => {
  if (!await getUser()) return [];
  const [supabase, today] = await Promise.all([createClient(), todayHere()]);
  const { data } = await supabase.rpc("my_this_day", { p_day: today });
  type Row = Omit<ThisDay, "entityId"> & { entity: string; street: string | null };
  return ((data ?? []) as Row[]).map(({ entity, street, ...r }) => ({ ...r, entityId: entity, name: branchOut(r.type, r.name, street) }));
});
