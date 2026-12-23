import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { ListLook } from "@/lib/categories";
import { branchName, getFollowedLists, getUser } from "@/lib/data";

export const MAX_PINS = 8;

export type ProfileList = {
  id: string; name: string; slug: string; categoryKey: string | null; look: ListLook; done: number; total: number;
  /** The part of the list that counts for this person, such as Europe. */
  part: string | null; pin: number | null; hidden: boolean;
  /** Only on someone else's page: you follow this list as well. */
  yours: boolean;
};
export type Diary = {
  /** Different things, before any filter. */
  things: number; matched: number;
  categories: { key: string; n: number }[]; years: { year: number | null; n: number }[]; rows: DiaryRow[];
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
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type RawLog = {
  id: string; entity: string; name: string; slug: string; type: string; street: string | null; place: string | null;
  day: string | null; prec: "day" | "month" | "year" | "unknown"; rating: number | null; private: boolean;
};
type Raw = Omit<Diary, "rows" | "failed"> & { rows: RawLog[] };

/** Your logs, newest first; "wishlisted" gives what you keep for later. */
export async function getDiary(opts: { status?: "logged" | "wishlisted"; category?: string | null; q?: string; limit?: number } = {}): Promise<Diary> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_logs_page", {
    p_status: opts.status ?? "logged", p_category: opts.category ?? null, p_q: opts.q?.trim().slice(0, 80) || null, p_limit: opts.limit ?? 100,
  });
  const raw = (data ?? { things: 0, matched: 0, categories: [], years: [], rows: [] }) as Raw;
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

type MyProfile = { username: string; display_name: string; bio: string | null; show_lists: boolean };

/** Your own profile row, or null when signed out. */
export const getMyProfile = cache(async (): Promise<MyProfile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("username,display_name,bio,show_lists").eq("id", user.id).maybeSingle();
  return data as MyProfile | null;
});

/** The lists you follow, with your pins, parts and which ones you hide from others. */
export async function getMyLists(): Promise<ProfileList[]> {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const [lists, { data }] = await Promise.all([
    getFollowedLists(),
    supabase.from("user_list_settings").select("list_id,pin_position,progress_hidden,entities(canonical_name)").eq("user_id", user.id),
  ]);
  type Row = { list_id: number; pin_position: number | null; progress_hidden: boolean; entities: { canonical_name: string } | null };
  const settings = new Map(((data ?? []) as unknown as Row[]).map((r) => [String(r.list_id), r]));
  return lists.map((l) => {
    const s = settings.get(l.id);
    return {
      id: l.id, name: l.name, slug: l.slug, categoryKey: l.categoryKey, look: l.look, done: l.done, total: l.total,
      part: s?.entities?.canonical_name ?? null, pin: s?.progress_hidden ? null : s?.pin_position ?? null,
      hidden: !!s?.progress_hidden, yours: false,
    };
  });
}

/** A profile by username. Someone else's holds only what they show: counts and pins, and their lists when they opened them. */
export const getProfile = cache(async (username: string): Promise<Profile | null> => {
  const me = await getMyProfile();
  if (me && me.username.toLowerCase() === username.toLowerCase()) {
    const [lists, diary] = await Promise.all([getMyLists(), getDiary({ limit: 0 })]);
    return {
      username: me.username, name: me.display_name || me.username, bio: me.bio, mine: true, open: me.show_lists,
      things: diary.things, listCount: lists.length, lists,
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("profile_page", { p_username: username });
  if (error) throw new Error("The profile did not load.");
  if (!data) return null;
  const p = data as {
    username: string; name: string; bio: string | null; open: boolean; things: number; lists: number;
    rows: { id: string; name: string; slug: string; category: string | null; icon: string | null; hue: string | null; pin: number | null; part: string | null; done: number; total: number; yours: boolean }[];
  };
  return {
    username: p.username, name: p.name || p.username, bio: p.bio, mine: false, open: p.open, things: p.things, listCount: p.lists,
    lists: p.rows.map(({ category, icon, hue, ...r }) => ({ ...r, categoryKey: category, look: { icon, hue }, hidden: false })),
  };
});

/** Pinned lists: finished ones first, then the ones on their way, each in the order they were pinned. */
export function pinned(lists: ProfileList[]) {
  const pins = lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!);
  const finished = (l: ProfileList) => l.total > 0 && l.done >= l.total;
  return { badges: pins.filter(finished), rings: pins.filter((l) => !finished(l)) };
}
