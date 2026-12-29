import "server-only";
import { cache } from "react";
import { daysAgo } from "@/lib/about";
import { headingOf } from "@/lib/categories";
import { cacheLife, cacheTag } from "next/cache";
import { getMyProfile, getUser, type ViewRow } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { SITE_URL } from "@/lib/site";
import { CATALOGUE, EXPLORE, shared } from "@/lib/shared";
import { publicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { todayHere } from "@/lib/today";
import { type Held, EXTRA_DETAILS, type CategoryOption, type Heading, type Found, type ListChange, type ListIdea, type ListLinks, type ListCare, type ListStats, type ListSuggestion, type OwnList, type Person, type MakerProfile, type Source, type Unplaced, type Visual } from "@/lib/own-lists";

/** Rows on one page of the edit screen. */
export const OWN_PAGE = 200;

/** A list to change, or to put things on. Null when that is not up to you. */
export async function getOwnList(id: string, q: string | null, page: number): Promise<OwnList | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_own_list", { p_id: Number(id), p_q: q, p_limit: OWN_PAGE, p_offset: page * OWN_PAGE });
  if (error) throw new Error(`my_own_list: ${error.message}`);
  return data as OwnList | null;
}

/** What you added to it by name and has no place on the map yet, where that says something. */
export async function getUnplaced(id: string): Promise<Unplaced | null> {
  const { data, error } = await (await createClient()).rpc("my_unplaced", { p_list: Number(id) });
  return error ? null : (data as Unplaced | null);
}

/** Where others find your list: "/lotte/l/" and what comes after it. */
export async function getAddress(id: string): Promise<{ start: string; address: string } | null> {
  const supabase = await createClient();
  const [{ data }, me] = await Promise.all([supabase.from("lists").select("address").eq("id", Number(id)).maybeSingle(), getMyProfile()]);
  return data?.address && me ? { start: `${new URL(SITE_URL).host}/${me.username}/l/`, address: data.address as string } : null;
}

/** Whether your list shows with large photos, and what it needs for that. Null when it is somebody else's. */
export async function getVisual(id: string): Promise<Visual | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_visual_list", { p_id: Number(id) });
  return data as Visual | null;
}
/** Your list as others would see it with large photos. */
export async function getPreview(id: string): Promise<OpenList | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_list_preview", { p_id: Number(id) });
  if (error) throw new Error(`my_list_preview: ${error.message}`);
  return data as OpenList | null;
}

/** How far you are with a profile as a maker. */
export async function getMaker(): Promise<MakerProfile | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_maker_profile");
  return data as MakerProfile | null;
}
/** The profile of somebody who makes lists for others. Null for everybody else: they have the usual one. */
export type MakerPage = { username: string; name: string; bio: string; photo: string | null; instagram: string | null; website: string | null; lists: { id: string; name: string; path: string; category: string; icon: string | null; hue: string | null; things: number; paid: boolean; /** Only of a visual list. */ cover: string | null }[] };
export const getMakerPage = cache(async (username: string): Promise<MakerPage | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("maker_page", { p_username: username });
  const p = data as (Omit<MakerPage, "photo"> & { avatar: string | null }) | null;
  return p && { ...p, photo: photoUrl(p.avatar) };
});
/** The first steps of somebody who came in through a list. Null when there is nothing to show. */
export type FirstSteps = { logged: boolean; follows: boolean; list: { id: string; name: string; done: number } | null };
export async function getFirstSteps(): Promise<FirstSteps | null> {
  if (!(await getUser())) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_first_steps");
  return data as FirstSteps | null;
}

/** What closed, is on it twice, or is new on the list it was copied from. A failure never keeps the page away. */
export async function getListLook(id: string): Promise<ListCare> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_list_look", { p_id: Number(id) });
  return (data ?? {}) as ListCare;
}
/** Which of your own lists have something to look at or to answer, for the mark on your profile. */
export const getListsToLook = cache(async (): Promise<string[]> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_lists_to_look");
  return (data ?? []) as string[];
});

/** What the followers of your list did. Null when it is somebody else's. */
export async function getListStats(id: string): Promise<ListStats | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_list_stats", { p_id: Number(id) });
  if (error) throw new Error(`my_list_stats: ${error.message}`);
  return data as ListStats | null;
}
/** What is suggested for a list and still open: all of it on your own, only yours on somebody else’s. */
export async function getListIdeas(id: string): Promise<ListIdea[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_list_ideas", { p_list: Number(id) });
  return (data ?? []) as ListIdea[];
}
/** What others changed on your list in the last month. */
export async function getListChanges(id: string): Promise<ListChange[]> {
  const [supabase, today] = await Promise.all([createClient(), todayHere()]);
  const { data } = await supabase.rpc("my_list_changes", { p_list: Number(id) });
  return ((data ?? []) as (Omit<ListChange, "when"> & { at: string })[]).map(({ at, ...c }) => ({ ...c, when: daysAgo(at.slice(0, 10), today) }));
}
/** Who else has your list: how many follow it, and how many help with it. */
export async function getHeld(id: string): Promise<Held | null> {
  const supabase = await createClient();
  const [f, l] = await Promise.all([supabase.rpc("list_follower_counts", { p_list_ids: [Number(id)] }), supabase.rpc("my_list_links", { p_list: Number(id) })]);
  // No links at all: it isn't yours.
  if (f.error || l.error || !l.data) return null;
  return { followers: Number((f.data as { followers: number }[])[0]?.followers ?? 0), helpers: (l.data as { people: unknown[] }).people.length };
}
/** The links to your list and who joined. Null when it is somebody else's. */
export async function getListLinks(id: string): Promise<ListLinks | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_list_links", { p_list: Number(id) });
  const links = data as { look: string | null; add: string | null; people: (Omit<Person, "photo"> & { avatar: string | null })[] } | null;
  return links && { ...links, people: links.people.map(({ avatar, ...p }) => ({ ...p, photo: photoUrl(avatar) })) };
}
/** A list of somebody as people see it who come in through a link: `open_page()` in the database. */
export type OpenList = {
  id: string; slug: string; name: string; description: string | null; category: string; icon: string | null; hue: string | null; word: string | null;
  /** Its order shows as numbers. */ numbers: boolean; /** With large photos and a cover. */ visual: boolean; /** Its maker is paid for it. */ paid: boolean; /** The photo its maker chose for on top. */ cover: string | null; /** Through its link only: who joins does it together with the others. */ together?: boolean; /** Its own address: "/lotte/l/europe-by-camper". */ path: string;
  by: string; /** Only when others may see their profile. */ maker: { username: string; photo: string | null } | null;
  /** What its maker shows with the things, by thing. */ photos: Record<string, string[]> | null;
  page: { total: number; rows: ViewRow[] };
  points: { count: number; points: [number, number, number, number][] };
};
export type SharedList = OpenList & { mine: boolean; joined: boolean };
/** A list through its secret link, also without an account. Null when the link is off. */
export const getShared = cache(async (code: string): Promise<SharedList | null> => {
  if (!/^[0-9a-f]{32}$/.test(code)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shared_list", { p_code: code });
  if (error) throw new Error(`shared_list: ${error.message}`);
  return data as SharedList | null;
});
/** Read as somebody without an account, so it is the same for everybody. A change by its maker clears it. */
async function sharedOpen(slug: string): Promise<OpenList | null> {
  "use cache: remote";
  cacheTag(CATALOGUE, EXPLORE);
  cacheLife({ stale: 60, revalidate: 600, expire: 86400 });
  const { data, error } = await publicClient().rpc("open_list", { p_slug: slug });
  if (error) throw new Error(`open_list: ${error.message}`);
  return data as OpenList | null;
}
/** A public list that somebody made. Null for every other list, and for one too long to tick on one page. */
export const getOpen = cache((slug: string): Promise<OpenList | null> => shared(() => sharedOpen(slug), async () => (await publicClient().rpc("open_list", { p_slug: slug })).data as OpenList | null));
/** Which list stands at /username/l/address, also when it had another name then. Null when it is gone or not yours to see. */
export const getListAt = cache(async (username: string, address: string): Promise<string | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_at", { p_username: username, p_address: address });
  if (error) throw new Error(`list_at: ${error.message}`);
  return data as string | null;
});
/** Open suggestions for your list. */
export async function getListSuggestions(id: string): Promise<ListSuggestion[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_list_suggestions", { p_list: Number(id) });
  return (data ?? []) as ListSuggestion[];
}

export type Notice = { id: string; kind: "approved" | "declined" | "taken_down" | "followers" | "suggested" | "joined" | "invited" | "used" | "not_used" | "given" | "visual" | "left_off" | "moved"; n: number; /** The place that was left off. */ thing: string | null; /** Why a list was not approved. */ reason: string | null; list: { id: string; name: string; slug: string } };
/** What happened to your lists since you last looked, newest first. */
export const getNotices = cache(async (): Promise<Notice[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("notices").select("id,kind,n,reason,thing,lists(id,name,slug)").is("seen_at", null).order("created_at", { ascending: false }).limit(10);
  return ((data ?? []) as unknown as (Omit<Notice, "id" | "list"> & { id: number; lists: { id: number; name: string; slug: string } | null })[])
    .flatMap((r) => (r.lists ? [{ id: String(r.id), kind: r.kind, n: r.n, reason: r.reason, thing: r.thing, list: { ...r.lists, id: String(r.lists.id) } }] : []));
});
/** For the dot on Profile. Once per request. */
export const hasNotices = cache(async (): Promise<boolean> => {
  if (!(await getUser())) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("notices").select("id").is("seen_at", null).limit(1);
  return !!data?.length;
});
/** One thing to start a new list with. */
export async function getPick(id: string): Promise<Found | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("entities").select("id,canonical_name,entity_types(key)").eq("id", id).maybeSingle();
  const e = data as unknown as { id: number; canonical_name: string; entity_types: { key: string } | null } | null;
  return e ? { id: String(e.id), name: e.canonical_name, type: e.entity_types?.key ?? "other", country: null } : null;
}

/** The list somebody makes their own version of. Null when it is gone or not theirs to see. */
export async function getSource(list: string, part: string | null, fact: string | null, some: boolean): Promise<Source | null> {
  const supabase = await createClient();
  const [{ data: l }, { data: p }] = await Promise.all([
    supabase.from("lists").select("name,slug").eq("id", list).maybeSingle(),
    part ? supabase.from("entities").select("canonical_name").eq("id", part).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return l ? { list, slug: l.slug, name: l.name, part: part && p ? { id: part, name: p.canonical_name } : null, fact, some } : null;
}

/** The categories a list can stand under, as people know them: Golf, Rugby, Museums. */
export async function getHeadings(): Promise<Heading[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entity_types").select("key,entity_type_themes(themes(key))").is("merged_into_id", null).is("shown_under_id", null).neq("used_for", "things");
  return ((data ?? []) as unknown as { key: string; entity_type_themes: { themes: { key: string } | null }[] }[])
    .filter((r) => r.key !== "state" && r.key !== "territory")
    .map((r) => ({ key: r.key, name: headingOf(r.key), themes: r.entity_type_themes.flatMap((x) => x.themes?.key ?? []) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Kinds of things a list can be of, with what logging asks there. Parts of World Heritage Sites count as World Heritage. */
export async function getCategoryOptions(): Promise<CategoryOption[]> {
  const supabase = await createClient();
  const [{ data }, { data: fields }, { data: defs }, { data: themes }] = await Promise.all([
    supabase.from("entity_types").select("id,key,name,shown_under_id,used_for").is("merged_into_id", null).order("name"),
    supabase.from("entity_type_log_fields").select("entity_type_id,field_key,label_override,placement").order("position"),
    supabase.from("log_field_defs").select("key,label"),
    supabase.from("entity_type_themes").select("entity_type_id,themes(key)"),
  ]);
  const rows = (data ?? []) as { id: number; key: string; name: string; shown_under_id: number | null; used_for: string }[];
  const label = new Map([...((defs ?? []) as { key: string; label: string }[]).map((d) => [d.key, d.label] as const), ...EXTRA_DETAILS.map((d) => [d.key, d.label] as const)]);
  const asks = (id: number) => ((fields ?? []) as { entity_type_id: number; field_key: string; label_override: string | null; placement: string }[])
    // Every log has these two, so they say nothing about a category.
    .filter((f) => f.entity_type_id === id && f.field_key !== "status" && f.field_key !== "visibility")
    .map((f) => ({ key: f.field_key, label: f.label_override ?? label.get(f.field_key) ?? f.field_key, first: f.placement === "first" }));
  return rows.filter((r) => r.used_for !== "lists" && r.key !== "whs_component" && r.key !== "continent" && r.key !== "state")
    .map((r) => ({ key: r.key, name: r.name, under: rows.find((x) => x.id === r.shown_under_id)?.key ?? null, asks: asks(r.id),
      // A category that shows under another one stands where that one stands.
      themes: ((themes ?? []) as unknown as { entity_type_id: number; themes: { key: string } | null }[]).flatMap((x) => (x.entity_type_id === (r.shown_under_id ?? r.id) && x.themes ? [x.themes.key] : [])) }));
}
