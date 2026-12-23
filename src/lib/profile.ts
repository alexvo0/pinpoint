import "server-only";
import { cache } from "react";
import { getMyPlace } from "@/lib/nearby";
import { createClient } from "@/lib/supabase/server";
import type { ListLook } from "@/lib/categories";
import { followedName } from "@/lib/list-parts";
import { branchName, factsOf, getFollowedLists, getRatingOutOf, getUser } from "@/lib/data";
import type { PinnedFact, RawFacts } from "@/lib/list-facts";

export const MAX_PINS = 8;

/** The facts somebody pinned. A fact without an answer any more is left out. Nothing when it can't be read. */
export async function getPinnedFacts(username: string): Promise<PinnedFact[]> {
  const [{ data }, outOf] = await Promise.all([(await createClient()).rpc("profile_facts", { p_username: username }), getRatingOutOf()]);
  type Row = { id: string; name: string; slug: string; category: string | null; icon: string | null; hue: string | null; fact: string; raw: RawFacts };
  return ((data ?? []) as Row[]).flatMap((r) => {
    const f = factsOf(r.raw, r.category, outOf).find((x) => x.key === r.fact);
    return f ? [{ ...f, list: { id: r.id, name: r.name, slug: r.slug, categoryKey: r.category, look: { icon: r.icon, hue: r.hue } } }] : [];
  });
}

export type FriendState = "none" | "asked" | "asks_you" | "friends";

export type ProfileList = {
  id: string; name: string; slug: string; categoryKey: string | null; look: ListLook; done: number; total: number;
  pin: number | null; hidden: boolean;
  /** Only on someone else's page: you follow this list as well. */
  yours: boolean;
  /** Only on your own: the badge of this list was offered and the message closed. */
  badgeAsked?: boolean;
};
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
  year: number | null; date: string | null; shortDate: string | null; place: string | null; rating: number | null; private: boolean;
};
export type Profile = {
  username: string; name: string; bio: string | null; mine: boolean;
  /** Others may see all lists. Your own page always shows them to you. */
  open: boolean;
  things: number; listCount: number; lists: ProfileList[];
  /** Address of the photo in the round, or null for the letter. */
  photo: string | null; friends: number;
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

/** Where a profile photo is served from. Only files in our own bucket: an address from elsewhere gives null. */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(path)) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${path}`;
}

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
        id: r.id, entityId: r.entity, name: branchName(r.type, r.name, r.street), slug: r.slug, type: r.type,
        year: r.day ? y : null, date: r.day ? [shortDate, y].filter(Boolean).join(" ") : null, shortDate,
        place: r.place, rating: r.rating, private: r.private,
      };
    }),
  };
}

type MyProfile = { username: string; display_name: string; bio: string | null; show_lists: boolean; avatar_url: string | null };

/** Your own profile row, or null when signed out. */
export const getMyProfile = cache(async (): Promise<MyProfile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("username,display_name,bio,show_lists,avatar_url").eq("id", user.id).maybeSingle();
  return data as MyProfile | null;
});

/** The lists you follow, with your pins and which ones you hide from others. */
export async function getMyLists(): Promise<ProfileList[]> {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const [lists, { data }] = await Promise.all([
    getFollowedLists(),
    supabase.from("user_list_settings").select("list_id,pin_position,progress_hidden,badge_asked").eq("user_id", user.id),
  ]);
  type Row = { list_id: number; pin_position: number | null; progress_hidden: boolean; badge_asked: boolean };
  const settings = new Map(((data ?? []) as Row[]).map((r) => [String(r.list_id), r]));
  return lists.map((l) => {
    const s = settings.get(l.id);
    return {
      id: l.id, name: followedName(l.name, l.parts?.map((p) => p.name)), slug: l.slug, categoryKey: l.categoryKey, look: l.look, done: l.done, total: l.total,
      pin: s?.progress_hidden ? null : s?.pin_position ?? null,
      hidden: !!s?.progress_hidden, yours: false, badgeAsked: !!s?.badge_asked,
    };
  });
}

/** A profile by username. Someone else's holds only what they show: counts and pins, and their lists when they opened them. */
export const getProfile = cache(async (username: string): Promise<Profile | null> => {
  const me = await getMyProfile();
  if (me && me.username.toLowerCase() === username.toLowerCase()) {
    const [lists, diary, friends, place] = await Promise.all([getMyLists(), getDiary({ limit: 0 }), getMyFriends(), getMyPlace()]);
    return {
      username: me.username, name: me.display_name || me.username, bio: me.bio, mine: true, open: me.show_lists,
      things: diary.things, listCount: lists.length, lists,
      photo: photoUrl(me.avatar_url), friends: friends.friends.length, state: "none", asks: friends.asks.length,
      place: place?.countryId || place?.cityId ? place : null,
    };
  }
  return getShownProfile(username);
});

/** A profile as its page shows it to others, also when it is your own. Null when it is closed to you. */
export async function getShownProfile(username: string): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("profile_page", { p_username: username });
  if (error) throw new Error("The profile did not load.");
  if (!data) return null;
  const p = data as {
    username: string; name: string; bio: string | null; open: boolean; things: number; lists: number;
    avatar: string | null; friends: number; state: FriendState; place: Profile["place"];
    rows: { id: string; name: string; slug: string; category: string | null; icon: string | null; hue: string | null; pin: number | null; done: number; total: number; yours: boolean; /** Only these parts are followed. */ parts?: string[] | null }[];
  };
  return {
    username: p.username, name: p.name || p.username, bio: p.bio, mine: false, open: p.open, things: p.things, listCount: p.lists,
    photo: photoUrl(p.avatar), friends: p.friends, state: p.state, asks: 0, place: p.place,
    lists: p.rows.map((r) => ({
      id: r.id, name: followedName(r.name, r.parts), slug: r.slug, categoryKey: r.category, look: { icon: r.icon, hue: r.hue }, done: r.done, total: r.total,
      pin: r.pin, hidden: false, yours: r.yours,
    })),
  };
}

/** The finished list whose badge to offer: not pinned, not hidden and not offered before. None when the row is full (`facts` are in it too). */
export function badgeToOffer(lists: ProfileList[], facts = 0): ProfileList | null {
  if (lists.filter((l) => l.pin != null).length + facts >= MAX_PINS) return null;
  return lists.find((l) => l.total > 0 && l.done >= l.total && l.pin == null && !l.hidden && !l.badgeAsked) ?? null;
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

export type CompareTab = "them" | "both" | "me";
export type Comparison = {
  list: string; slug: string; category: string | null; username: string; name: string; photo: string | null;
  total: number; them: number; both: number; me: number;
  rows: { id: string; name: string; slug: string; type: string; place: string | null }[];
};

/** One list, a friend and you. Null unless you are friends and they show the list. */
export async function getComparison(username: string, slug: string, tab: CompareTab, limit: number): Promise<Comparison | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("compare_list", { p_username: username, p_slug: slug, p_tab: tab, p_limit: limit });
  if (error) throw new Error("The comparison did not load.");
  if (!data) return null;
  const { avatar, rows, ...c } = data as Omit<Comparison, "photo" | "rows"> & { avatar: string | null; rows: (Comparison["rows"][number] & { street: string | null })[] };
  return {
    ...c, name: c.name || c.username, photo: photoUrl(avatar),
    rows: rows.map(({ street, ...r }) => ({ ...r, name: branchName(r.type, r.name, street) })),
  };
}

/** Pinned lists: finished ones first, then the ones on their way, each in the order they were pinned. */
export function pinned(lists: ProfileList[]) {
  const pins = lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!);
  const finished = (l: ProfileList) => l.total > 0 && l.done >= l.total;
  return { badges: pins.filter(finished), rings: pins.filter((l) => !finished(l)) };
}
