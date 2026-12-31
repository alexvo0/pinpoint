"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { PinnedFact } from "@/lib/list-facts";
import type { Audience } from "@/lib/nearby";
import { getMyProfile } from "@/lib/data";
import { getCommonFriends, getFriendsGet, getMyBeen, getStatIdeas, type Friend } from "@/lib/profile";
import { PARTS, type Part } from "@/lib/profile-layout";
import type { OutOf } from "@/lib/rating";
import { createClient } from "@/lib/supabase/server";
import { afterChoice, FRIENDS_SEE, OTHERS_SEE, othersGet, type FriendsGet, type OthersGet } from "@/lib/who-sees";

type Result = { ok: boolean; error?: string };

async function requireUser(next: string) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user: { id: sub } };
}

const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/** The lists on top of your profile, in this order. */
export async function setPins(listIds: string[]): Promise<Result> {
  if (!Array.isArray(listIds) || listIds.length > 8 || !listIds.every(idOk)) return { ok: false };
  const { supabase } = await requireUser("/me");
  const { error } = await supabase.rpc("set_my_pins", { p_list_ids: listIds.map(Number) });
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

type Stat = { list: string; key: string };
const statOk = (s: Stat) => idOk(s?.list) && typeof s.key === "string" && /^[a-z_]{1,20}$/.test(s.key);

/** What somebody chose for the row on their profile: the lists, when they changed, and stats that went off or came on. What goes makes room first. */
export async function savePins(input: { lists?: string[]; off: Stat[]; on: Stat[] }): Promise<Result> {
  const { lists, off, on } = input ?? {};
  if (![off, on].every((x) => Array.isArray(x) && x.length <= 8 && x.every(statOk)) || (lists && (!Array.isArray(lists) || lists.length > 8 || !lists.every(idOk)))) return { ok: false };
  const { supabase } = await requireUser("/me");
  const set = async (s: Stat, p_on: boolean) => { const { data, error } = await supabase.rpc("set_fact_pin", { p_list_id: Number(s.list), p_fact: s.key, p_on }); return !error && data === "ok"; };
  let ok = (await Promise.all(off.map((s) => set(s, false)))).every(Boolean);
  if (ok && lists) ok = !(await supabase.rpc("set_my_pins", { p_list_ids: lists.map(Number) })).error;
  // One by one: the order they come in is the order on the profile, and each counts what is there.
  for (const s of on) ok = ok && await set(s, true);
  refresh();
  return { ok };
}

/** Stats to choose from for these lists of yours, best first. Null when they didn't load. */
export async function statIdeas(listIds: string[], pinned: string[]): Promise<PinnedFact[] | null> {
  if (!Array.isArray(listIds) || listIds.length > 30 || !listIds.every(idOk) || !Array.isArray(pinned)) return null;
  await requireUser("/me");
  return getStatIdeas(listIds, pinned.filter((k) => typeof k === "string").slice(0, 8)).catch(() => null);
}

/** How your profile is arranged: which parts show, the order of parts, lists and pins, and who sees the map. Only what you give changes. */
export async function arrangeProfile(input: { parts?: Part[]; lists?: string[]; pins?: string[]; mapFor?: Audience; /** The ready choice of pins came: it comes once. */ pinsAsked?: true }): Promise<Result> {
  const { parts, lists, pins, mapFor, pinsAsked } = input ?? {};
  const texts = (v: unknown, most: number, ok: (x: string) => boolean) => v === undefined || (Array.isArray(v) && v.length <= most && new Set(v).size === v.length && v.every((x) => typeof x === "string" && ok(x)));
  if (!texts(parts, PARTS.length, (x) => PARTS.some((p) => p === x)) || !texts(lists, 1000, idOk) || !texts(pins, 16, (x) => /^\d{1,18}(:[a-z_]{1,20})?$/.test(x)) || (mapFor !== undefined && !["private", "friends", "public"].includes(mapFor))) return { ok: false };
  const { supabase, user } = await requireUser("/me");
  const { error } = await supabase.from("profile_layouts").upsert(
    { user_id: user.id, ...(parts && { parts }), ...(lists && { lists: lists.map(Number) }), ...(pins && { pins }), ...(mapFor && { map_for: mapFor }), ...(pinsAsked && { pins_asked: true }), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** How many countries the map would show, for the switch that puts it on your profile. */
export async function countriesBeen(): Promise<number> {
  await requireUser("/me");
  return (await getMyBeen())?.codes.length ?? 0;
}

/** Shows a fact about one of your lists on your profile, or takes it off. */
export async function setFactPin(listId: string, fact: string, on: boolean): Promise<Result> {
  if (!idOk(listId) || typeof fact !== "string" || !/^[a-z_]{1,20}$/.test(fact)) return { ok: false };
  const { supabase } = await requireUser("/me");
  const { data, error } = await supabase.rpc("set_fact_pin", { p_list_id: Number(listId), p_fact: fact, p_on: on === true });
  if (error) return { ok: false };
  if (data === "full") return { ok: false, error: "Your profile has eight pins. Take one off first" };
  if (data === "hidden") return { ok: false, error: "You keep this list to yourself" };
  refresh();
  return { ok: true };
}

/** What friends and everybody else see of you. Friends never see less than everybody, so one can take the other along: what is closed goes first. */
export async function setWhoSees(chosen: { friends?: FriendsGet; others?: OthersGet }): Promise<Result> {
  const { friends, others } = chosen ?? {};
  if ((friends !== undefined && !FRIENDS_SEE.includes(friends)) || (others !== undefined && !OTHERS_SEE.includes(others))) return { ok: false };
  const { supabase, user } = await requireUser("/settings");
  const [me, mine] = await Promise.all([getMyProfile(), getFriendsGet()]);
  if (!me) return { ok: false };
  const now = { friends: mine, others: othersGet(me) }, next = afterChoice(now, { ...(friends && { friends }), ...(others && { others }) }), at = new Date().toISOString();
  if (next.others !== now.others) {
    const { data, error } = await supabase.from("profiles").update({ profile_public: next.others !== "nothing", show_lists: next.others === "counts", updated_at: at }).eq("id", user.id).select("id");
    if (error || !data?.length) return { ok: false };
  }
  if (friends || next.friends !== now.friends) {
    const { error } = await supabase.from("profile_layouts").upsert({ user_id: user.id, friends_see: next.friends, updated_at: at }, { onConflict: "user_id" });
    if (error) return { ok: false };
  }
  refresh();
  return { ok: true };
}

/** Ratings in stars or out of 10. What was given stays as it is; only how it shows changes. */
export async function setRatingOutOf(outOf: OutOf): Promise<Result> {
  const { supabase, user } = await requireUser("/settings");
  const { data, error } = await supabase.from("profiles")
    .update({ rating_out_of: outOf === 10 ? 10 : 5, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error || !data?.length) return { ok: false };
  refresh();
  return { ok: true };
}

/** Hides one list from everybody else. A hidden list loses its pin. */
export async function setListHidden(listId: string, hidden: boolean): Promise<Result> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/settings");
  const { error } = await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), progress_hidden: hidden === true, ...(hidden ? { pin_position: null } : {}), updated_at: new Date().toISOString() },
    { onConflict: "user_id,list_id" },
  );
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

const USERNAME = /^[a-z0-9][a-z0-9_]{2,29}$/, BAD_USERNAME = "A username has 3 to 30 letters, numbers or underscores.";
/** `moves`: saved on the profile itself with another username, so the page goes there by itself. */
export async function saveProfile(input: { name: string; username: string; bio: string; moves?: boolean }): Promise<Result> {
  const name = String(input.name ?? "").trim().slice(0, 60);
  const username = String(input.username ?? "").trim().toLowerCase();
  const bio = String(input.bio ?? "").trim().slice(0, 160);
  if (!name) return { ok: false, error: "Fill in a name." };
  if (!USERNAME.test(username)) return { ok: false, error: BAD_USERNAME };
  const { supabase, user } = await requireUser("/settings");
  const { data, error } = await supabase.from("profiles")
    .update({ display_name: name, username, bio: bio || null, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error?.code === "23505") return { ok: false, error: "That username is taken." };
  if (error || !data?.length) return { ok: false, error: "That didn't save. Please try again." };
  if (!input.moves) refresh();
  return { ok: true };
}

/** Only another username, from the pop-up for somebody new. */
export async function setUsername(typed: string): Promise<Result> {
  const username = String(typed ?? "").trim().toLowerCase();
  if (!USERNAME.test(username)) return { ok: false, error: BAD_USERNAME };
  const { supabase, user } = await requireUser("/settings");
  const { data, error } = await supabase.from("profiles").update({ username, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error?.code === "23505") return { ok: false, error: "That username is taken." };
  if (error || !data?.length) return { ok: false, error: "That didn't save. Please try again." };
  refresh();
  return { ok: true };
}

/** Puts the badge of a finished list on your profile, behind the pins you have. */
export async function pinBadge(listId: string): Promise<Result> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/me");
  const { data, error } = await supabase.from("user_list_settings").select("list_id")
    .eq("user_id", user.id).not("pin_position", "is", null).order("pin_position");
  if (error) return { ok: false };
  const pinned = await setPins([...(data ?? []).map((r) => String(r.list_id)).filter((id) => id !== listId), listId]);
  return pinned.ok ? closeBadge(listId) : pinned;
}

/** Closes the message that offers the badge. It doesn't come back for this list. */
export async function closeBadge(listId: string): Promise<Result> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/me");
  const { error } = await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), badge_asked: true, updated_at: new Date().toISOString() }, { onConflict: "user_id,list_id" });
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** The photo in the round: a file you just put in your own folder, or null for the letter. The old file goes. */
export async function setPhoto(path: string | null): Promise<Result> {
  const { supabase, user } = await requireUser("/settings");
  if (path !== null && !(typeof path === "string" && path.startsWith(`${user.id}/`) && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(path))) return { ok: false };
  const { data: old } = await supabase.from("profiles").select("avatar_url").eq("id", user.id).maybeSingle();
  const { data, error } = await supabase.from("profiles")
    .update({ avatar_url: path, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error || !data?.length) return { ok: false };
  if (old?.avatar_url?.startsWith(`${user.id}/`) && old.avatar_url !== path) await supabase.storage.from("avatars").remove([old.avatar_url]);
  refresh();
  return { ok: true };
}

/** What stood behind the bell when the page was made (`at`) is seen: the number and the dot go. What came in since stays new. */
export async function newsSeen(at: string): Promise<void> {
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return;
  const { supabase } = await requireUser("/notifications");
  const { error } = await supabase.rpc("my_news_seen", { p_at: at });
  if (!error) refresh();
}

type Asked = Result & { state?: string; /** They follow nothing yet: who came in through this link still has the first minutes to go. */ isNew?: boolean };
async function followsNothing(supabase: Awaited<ReturnType<typeof createClient>>, me: string): Promise<boolean> {
  const { data, error } = await supabase.from("list_follows").select("list_id").eq("user_id", me).limit(1);
  return !error && !data.length;
}

/** "Invite a friend": asks whoever sent this link. They still say yes. */
export async function takeInvite(code: string): Promise<Asked> {
  if (typeof code !== "string" || !/^[0-9a-f]{32}$/.test(code)) return { ok: false };
  const { supabase, user } = await requireUser(`/i/${code}`);
  const [{ data, error }, isNew] = await Promise.all([supabase.rpc("my_take_invite", { p_code: code }), followsNothing(supabase, user.id)]);
  if (error) return { ok: false };
  refresh();
  return { ok: true, state: String(data), isNew };
}

/** The friends you share with somebody, for the pop-up on their profile. Null when they didn't load. */
export async function commonFriends(username: string): Promise<Friend[] | null> {
  if (typeof username !== "string" || username.length > 40) return null;
  await requireUser(`/u/${username}`);
  return getCommonFriends(username);
}

/** Ask someone, say yes ("add" does both), say no, or stop being friends. */
export async function setFriend(username: string, action: "add" | "decline" | "remove"): Promise<Asked> {
  if (typeof username !== "string" || username.length > 40 || !["add", "decline", "remove"].includes(action)) return { ok: false };
  const { supabase, user } = await requireUser(`/u/${username}`);
  const [{ data, error }, isNew] = await Promise.all([supabase.rpc("set_friend", { p_username: username, p_action: action }), action === "add" && followsNothing(supabase, user.id)]);
  if (error) return { ok: false };
  refresh();
  return { ok: true, state: String(data), isNew };
}
