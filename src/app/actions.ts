"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { withFlags } from "@/lib/countries";
import type { Followed, FollowChoices } from "@/lib/list-parts";
import type { ThemesAs } from "@/lib/home-themes";
import { createClient } from "@/lib/supabase/server";
import { readSaw } from "@/lib/venues";
import { isWay, type Way } from "@/lib/ways";
import { priceOf, type Price } from "@/lib/currency";
import { cleanLog, type LogInput } from "@/lib/log-input";
import { LOG_COLS, readLog, readWay, type EntityLog } from "@/lib/data";
import { isBare } from "@/lib/log-lines";
import { asFollowed, type Progress } from "@/lib/moved";

// After a change of your own, `refresh()` draws the page again and forgets the pages your browser kept. Not
// `revalidatePath`: that also empties the cache everybody shares (src/lib/shared.ts), so each tick would slow the app down.
async function requireUser(next: string) {
  const supabase = await createClient();
  // getClaims checks the token locally, so a tick costs no round trip to the Auth server.
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user: { id: sub } };
}

const idOk = (v: string) => /^\d{1,18}$/.test(v);
const keyOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);

/** What somebody can follow of a list and follows now, or the parts with this name. Null when it didn't load. */
export async function followChoices(listId: string, part: string | null = null, q: string | null = null): Promise<FollowChoices | null> {
  if (!idOk(listId) || (part !== null && !idOk(part)) || (q !== null && typeof q !== "string")) return null;
  const [supabase, head] = [await createClient(), await headers()];
  // The country of the connection, for one of the first choices. It is not kept.
  const country = head.get("x-vercel-ip-country");
  const { data, error } = await supabase.rpc("my_follow_choices", {
    p_list: Number(listId), p_part: part && Number(part), p_country: country && /^[A-Z]{2}$/.test(country) ? country : null, p_q: q?.trim().slice(0, 60) ?? null,
  });
  if (error || !data) return null;
  const choices = data as FollowChoices;
  return { ...choices, parts: await withFlags(supabase, choices.parts) };
}

const wayOk = (way: unknown) => way === undefined || way === null || isWay(way);
/** What to ask before somebody follows this list: driven or spotted? Null when there is nothing to ask, or they follow it already. */
async function waysToAsk({ supabase, user }: Awaited<ReturnType<typeof requireUser>>, listId: string): Promise<string[] | null> {
  const [{ data: list }, { data: follow }] = await Promise.all([
    supabase.from("lists").select("owner_id,left_at,catalogues(entity_types(ways))").eq("id", Number(listId)).maybeSingle(),
    supabase.from("list_follows").select("list_id").eq("user_id", user.id).eq("list_id", Number(listId)).maybeSingle(),
  ]);
  const l = list as unknown as { owner_id: string | null; left_at: string | null; catalogues: { entity_types: { ways: string[] | null } | null } | null } | null;
  return !follow && l && !l.owner_id && !l.left_at ? l.catalogues?.entity_types?.ways ?? null : null;
}

/** Follows a list. When it should ask something first, nothing happens yet: `ways` is what somebody can track (call again with
 *  `way`), `ask` the parts to choose from. `part`: the one on screen, offered first. */
export async function followOrAsk(listId: string, part: string | null, from: string, way?: Way | null): Promise<{ ok: boolean; ask?: FollowChoices; ways?: string[] }> {
  if (!idOk(listId) || !wayOk(way)) return { ok: false };
  const me = await requireUser(from);
  const ways = way === undefined ? await waysToAsk(me, listId) : null;
  if (ways) return { ok: true, ways };
  const c = await followChoices(listId, part);
  if (!c) return { ok: false };
  if (c.mode === "part") return { ok: true, ask: { ...c, way } };
  return setFollow(listId, true, [], from, way);
}

/** Follows the whole list, or only these parts of it. Not whole and no parts: stops following. `way`: what they track; undefined leaves it. */
export async function setFollow(listId: string, whole: boolean, parts: string[], from: string, way?: Way | null): Promise<{ ok: boolean }> {
  if (!idOk(listId) || !wayOk(way) || !Array.isArray(parts) || parts.length > 100 || !parts.every((p) => typeof p === "string" && idOk(p))) return { ok: false };
  const { supabase } = await requireUser(from);
  const { error } = await supabase.rpc("my_follow", { p_list: Number(listId), p_whole: whole === true, p_parts: parts.map(Number) });
  const set = !error && way !== undefined && (whole || parts.length) ? await supabase.rpc("my_set_way", { p_list: Number(listId), p_way: way }) : null;
  refresh();
  return { ok: !error && !set?.error };
}

/** Stops following a list from Home. What comes back puts all of it back: the place, the parts and what they track. */
export async function unfollow(listId: string): Promise<{ ok: boolean; was?: Followed }> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const [{ data: f }, { data: parts, error: noParts }] = await Promise.all([
    supabase.from("list_follows").select("whole, position, way").eq("user_id", user.id).eq("list_id", Number(listId)).maybeSingle(),
    supabase.from("list_part_choices").select("part_id").eq("user_id", user.id).eq("list_id", Number(listId)).eq("shown", true),
  ]);
  if (!f || noParts) return { ok: false };
  const { error } = await supabase.rpc("my_follow", { p_list: Number(listId), p_whole: false, p_parts: [] });
  refresh();
  return error ? { ok: false } : { ok: true, was: { ...(f as Pick<Followed, "whole" | "position" | "way">), parts: parts.map((p) => String(p.part_id)) } };
}
/** Undo of that. */
export async function followAgain(listId: string, was: Followed): Promise<{ ok: boolean }> {
  if (!idOk(listId) || !wayOk(was?.way) || !Number.isInteger(was.position) || !Array.isArray(was.parts) || was.parts.length > 1000 || !was.parts.every((p) => typeof p === "string" && idOk(p))) return { ok: false };
  const { supabase } = await requireUser("/");
  const { error } = await supabase.rpc("my_follow", { p_list: Number(listId), p_whole: was.whole === true, p_parts: was.whole === true ? [] : was.parts.map(Number), p_position: was.position });
  const set = !error && was.way ? await supabase.rpc("my_set_way", { p_list: Number(listId), p_way: was.way }) : null;
  refresh();
  return { ok: !error && !set?.error };
}

/** One part on or off: a line below a list you follow whole, or else what you follow. `position` puts it back where it was, and
 *  `way` what they tracked; both come back when a part goes off. `ways`: ask that first, nothing happened yet. */
export async function setPartFollow(listId: string, partId: string, on: boolean, from: string, position: number | null = null, way?: Way | null): Promise<{ ok: boolean; position: number | null; way?: Way | null; ways?: string[] }> {
  if (!idOk(listId) || !idOk(partId) || !wayOk(way) || (position !== null && !Number.isInteger(position))) return { ok: false, position: null };
  const me = await requireUser(from), { supabase } = me;
  const ways = on && position === null && way === undefined ? await waysToAsk(me, listId) : null;
  if (ways) return { ok: true, position: null, ways };
  const was = on ? way : ((await supabase.from("list_follows").select("way").eq("user_id", me.user.id).eq("list_id", Number(listId)).maybeSingle()).data as { way: Way | null } | null)?.way ?? null;
  const { data, error } = await supabase.rpc("my_follow_part", { p_list: Number(listId), p_part: Number(partId), p_on: on === true, p_position: position });
  const set = !error && on && way !== undefined ? await supabase.rpc("my_set_way", { p_list: Number(listId), p_way: way }) : null;
  refresh();
  return { ok: !error && !set?.error, position: (data as { position: number | null } | null)?.position ?? null, way: was };
}

/** Driven or spotted, for a list you follow. What was ticked the other way is kept. */
export async function setWay(listId: string, way: Way | null, from: string): Promise<{ ok: boolean }> {
  if (!idOk(listId) || !wayOk(way)) return { ok: false };
  const { supabase } = await requireUser(from);
  const { error } = await supabase.rpc("my_set_way", { p_list: Number(listId), p_way: way ?? null });
  refresh();
  return { ok: !error };
}

/** Shows a list you follow on Home, or keeps it away from there. You go on following it. */
export async function setListOnHome(listId: string, shown: boolean): Promise<{ ok: boolean }> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("list_follows").update({ on_home: shown }).eq("user_id", user.id).eq("list_id", Number(listId));
  refresh();
  return { ok: !error };
}

/** The order of the lists you follow, first to last. */
export async function setHomeOrder(listIds: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(listIds) || listIds.length > 1000 || !listIds.every((id) => typeof id === "string" && idOk(id))) return { ok: false };
  const { supabase } = await requireUser("/?edit=1");
  const { error } = await supabase.rpc("my_home_order", { p_list_ids: listIds.map(Number) });
  refresh();
  return { ok: !error };
}

/** Adds a theme to Home or takes it off. `byLists`: that is what your lists say anyway, so there is no choice to keep. */
export async function setHomeTheme(themeId: number, shown: boolean, byLists: boolean): Promise<{ ok: boolean }> {
  if (!Number.isInteger(themeId) || themeId < 1) return { ok: false };
  const { supabase, user } = await requireUser("/?edit=1");
  const { error } = byLists
    ? await supabase.from("user_themes").delete().eq("user_id", user.id).eq("theme_id", themeId)
    : await supabase.from("user_themes").upsert({ user_id: user.id, theme_id: themeId, shown, chosen_at: new Date().toISOString() }, { onConflict: "user_id,theme_id" });
  refresh();
  return { ok: !error };
}

/** How themes show on Home, or which folded ones are open. Only what you give changes. */
export async function setHomeLayout(input: { themes?: ThemesAs; open?: string[] }): Promise<{ ok: boolean }> {
  const { themes, open } = input ?? {};
  if ((themes !== undefined && !["headings", "folded", "none"].includes(themes)) || (open !== undefined && !(Array.isArray(open) && open.length <= 50 && open.every((k) => typeof k === "string" && /^[a-z0-9_-]{0,40}$/.test(k))))) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("home_layouts").upsert({ user_id: user.id, ...(themes && { themes }), ...(open && { open: [...new Set(open)] }), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  refresh();
  return { ok: !error };
}

/**
 * A tick on a list: a log without a date. Unticking removes only a bare tick: no date, details, names or photos.
 * `key`: the browser keeps this tick until it is sure (src/lib/waiting.ts) and may send it again, which then changes nothing.
 * `way`: spotted, or driven on a track, on a list where they track that. It is no log. What was filled in for something spotted
 * only goes with it when they are `sure`.
 */
export async function setTick(entityId: string, on: boolean, from: string, key?: string, way: Way | null = null, sure = false, /** Off a list of venues: only what they saw of that. */ saw: string | null = null) {
  if (!idOk(entityId) || !wayOk(way) || (saw !== null && !readSaw([saw]).length)) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const was = way && !on ? await readWay(supabase, entityId, way) : null;
  if (was === undefined) return { ok: false };
  if (was && !sure && (was.photos.length || !isBare(was.log))) return { ok: false, reason: "has-details" as const };
  const { data, error } = on && keyOk(key)
    ? await supabase.rpc("my_send_log", { p_key: key, p_entity: Number(entityId), ...(way ? { p_way: way } : {}) })
    : way ? await supabase.rpc("my_tick_way", { p_entity: Number(entityId), p_way: way, p_on: on })
    : await supabase.rpc("my_tick", { p_entity: Number(entityId), p_on: on, ...(saw && !on ? { p_saw: saw } : {}) });
  if (error) return { ok: false };
  if (data === "has-details") return { ok: false, reason: "has-details" as const };
  const paths = was?.photos.map((p) => p.path).filter((p) => p.startsWith(`${user.id}/`));
  if (paths?.length) await supabase.storage.from("log-photos").remove(paths);
  refresh();
  return { ok: true };
}

/** A tick on a list of venues: a log that says what they saw there, and nothing else yet. */
export async function setSaw(log: LogInput, from: string, key: string): Promise<{ ok: boolean }> {
  if (!idOk(log.entityId) || !keyOk(key)) return { ok: false };
  const { supabase } = await requireUser(from);
  const { data, error } = await supabase.rpc("my_send_log", { p_key: key, p_entity: Number(log.entityId), p_log: cleanLog({ status: "logged", another: log.another, fields: log.fields }) });
  if (error || (data as { error?: string } | null)?.error) return { ok: false };
  refresh();
  return { ok: true };
}

/** What was filled in for something spotted. Null: it isn't ticked. */
export async function wayDetails(entityId: string, way: Way): Promise<{ ok: boolean; log?: EntityLog; photos?: number }> {
  if (!idOk(entityId) || !isWay(way)) return { ok: false };
  const got = await readWay((await requireUser(`/e/${entityId}`)).supabase, entityId, way);
  return got ? { ok: true, log: got.log, photos: got.photos.length } : { ok: false };
}

/** Changes only these details of something spotted: its date and the note. Null takes one off; what isn't named stays. */
export async function saveWay(entityId: string, way: Way, more: Pick<Partial<LogInput>, "year" | "month" | "day" | "note">): Promise<{ ok: boolean }> {
  if (!idOk(entityId) || !isWay(way) || !more || typeof more !== "object") return { ok: false };
  const { supabase } = await requireUser(`/e/${entityId}`);
  const l = (await readWay(supabase, entityId, way))?.log;
  if (!l) return { ok: false };
  const { data, error } = await supabase.rpc("my_way_details", { p_entity: Number(entityId), p_way: way, p_log: cleanLog({ status: "logged", year: l.year, month: l.month, day: l.day, note: l.note, ...more }) });
  refresh();
  return { ok: !error && data === true };
}

export type Through = { n: number; items: { id: string; name: string; slug: string; type: string; year: number | null }[] };

/** The logs that tick this thing without a log of its own. */
export async function whyTicked(entityId: string): Promise<Through> {
  if (!idOk(entityId)) return { n: 0, items: [] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_through", { p_entity_id: Number(entityId) });
  if (error) throw new Error("Could not load.");
  return data as Through;
}

/** Unticks, on one list, a thing that is ticked through another log. The logs stay; ticking the thing itself undoes it. */
export async function untickOnList(listId: string, entityId: string, from: string) {
  if (!idOk(listId) || !idOk(entityId)) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { error } = await supabase.from("list_tick_exceptions").upsert(
    { user_id: user.id, list_id: Number(listId), entity_id: Number(entityId) },
    { onConflict: "user_id,list_id,entity_id", ignoreDuplicates: true },
  );
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** The line about ticks through other logs was on screen: don't show it again. No refresh, so it stays during this visit. */
export async function explained(subject: "list" | "entity" | "share", id: string) {
  if (!idOk(id) || !["list", "entity", "share"].includes(subject)) return;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") return;
  await supabase.from("tick_explained").upsert(
    { user_id: sub, subject, subject_id: Number(id) }, { onConflict: "user_id,subject,subject_id", ignoreDuplicates: true },
  );
}

export type SaveResult = { ok: boolean; /** The log it is in now. */ id?: string; error?: string; /** Sending it again won't help. */ refused?: boolean; moved?: Progress[] };

/** Saves a log. `my_save_log()` does it in one step and says which lists moved; this only cleans what the form sent. `key`: see `setTick()`. */
export async function saveLog(input: LogInput, key?: string): Promise<SaveResult> {
  if (!idOk(input.entityId)) return { ok: false, refused: true, error: "Unknown thing." };
  if (input.logId && !idOk(input.logId)) return { ok: false, error: "Unknown log." };
  const { supabase, user } = await requireUser(`/e/${input.entityId}`);

  const log = cleanLog(input);
  const { data, error } = keyOk(key) && !input.logId
    ? await supabase.rpc("my_send_log", { p_key: key, p_entity: Number(input.entityId), p_log: log })
    : await supabase.rpc("my_save_log", { p: { entity: input.entityId, log: input.logId ?? null, ...log } });
  const saved = data as { id?: string; error?: "logged" | "gone"; moved?: Progress[] } | null;
  if (error || !saved) return { ok: false, error: "Could not save." };
  if (saved.error) return { ok: false, refused: true, error: saved.error === "logged" ? "You have logged this already." : "This log is gone." };
  refresh();
  const moved = await asFollowed(supabase, user.id, saved.moved ?? []);
  return { ok: true, id: saved.id, moved };
}

/** Whether your counts of a list and its parts show a total. Null: what the list does by itself. */
export async function setShowTotal(listId: string, on: boolean | null, from: string): Promise<{ ok: boolean }> {
  if (!idOk(listId) || (on !== null && typeof on !== "boolean")) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { error } = await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), show_total: on, updated_at: new Date().toISOString() }, { onConflict: "user_id,list_id" },
  );
  refresh();
  return { ok: !error };
}

/** Said no to following these lists after a tick: never asked again. Nothing on the page changes, so it isn't drawn again. */
export async function noFollowAsk(listIds: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(listIds) || !listIds.length || listIds.length > 5 || !listIds.every(idOk)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("user_list_settings").upsert(
    listIds.map((id) => ({ user_id: user.id, list_id: Number(id), no_follow_ask: true, updated_at: new Date().toISOString() })), { onConflict: "user_id,list_id" },
  );
  return { ok: !error };
}

/** Folds the parts below a list on Home away, or opens them again. */
export async function setPartsFolded(listId: string, folded: boolean): Promise<{ ok: boolean }> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), parts_folded: folded, updated_at: new Date().toISOString() }, { onConflict: "user_id,list_id" },
  );
  refresh();
  return { ok: !error };
}

/** "Add a year" on a log that has no date: sets only the year. */
export async function setLogYear(logId: string, year: number, from: string) {
  if (!idOk(logId) || !Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { data, error } = await supabase.from("logs")
    .update({ occurred_on: `${year}-01-01`, occurred_precision: "year", updated_at: new Date().toISOString() })
    .eq("id", Number(logId)).eq("user_id", user.id).is("occurred_on", null).select("id");
  if (error || !data?.length) return { ok: false };
  refresh();
  return { ok: true };
}

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];
type LogRow = { id: number; log_photos: { storage_path: string }[] | null };

/** Deletes these logs of yours with their photos (files too), then counts again. Ticks through them go with them. */
async function deleteLogs(supabase: Db, userId: string, logs: LogRow[]): Promise<boolean> {
  const ids = logs.map((l) => l.id);
  const paths = logs.flatMap((l) => l.log_photos ?? []).map((p) => p.storage_path).filter((p) => p.startsWith(`${userId}/`));
  if (paths.length) {
    await supabase.from("log_photos").delete().in("log_id", ids);
    await supabase.storage.from("log-photos").remove(paths);
  }
  // Who was there goes with the log (on delete cascade).
  const { error } = await supabase.from("logs").delete().in("id", ids).eq("user_id", userId);
  if (error) return false;
  refresh();
  return true;
}

/** Removes one of your logs with its photos. */
export async function removeLog(logId: string) {
  if (!idOk(logId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { data: log } = await supabase.from("logs").select("id,log_photos(storage_path)")
    .eq("id", Number(logId)).eq("user_id", user.id).maybeSingle();
  return { ok: !!log && await deleteLogs(supabase, user.id, [log as LogRow]) };
}

/** A log as it was before it was taken off, to put it back as it stood. */
export type TakenOff = {
  entityId: string; status: "logged" | "wishlisted"; on: string | null; precision: string; rating: number | null; note: string | null;
  visibility: string; mode: string; fields: Record<string, unknown>; with: string[]; price: Price | null; createdAt: string;
};
export type Unlogged = { ok: boolean; /** Can't be undone, so this has to be asked first. */ ask?: { visits: number; photos: number }; back?: TakenOff };

/**
 * Takes something off again: your log of it, or the wish. One log without photos goes at once and comes back in the answer,
 * for Undo. Several visits or photos can't be brought back, so without `sure` nothing happens and the numbers come back.
 */
export async function unlog(entityId: string, status: "logged" | "wishlisted", sure = false): Promise<Unlogged> {
  if (!idOk(entityId) || (status !== "logged" && status !== "wishlisted")) return { ok: false };
  const { supabase, user } = await requireUser(`/e/${entityId}`);
  const { data, error } = await supabase.from("logs")
    .select("id,occurred_on,occurred_precision,rating,note,visibility,mode,fields,created_at,log_companions(companion_name),log_photos(storage_path),log_prices(amount,currency)")
    .eq("user_id", user.id).eq("entity_id", Number(entityId)).eq("status", status).order("id", { referencedTable: "log_companions" });
  if (error) return { ok: false };
  if (!data.length) { refresh(); return { ok: true }; }
  const photos = data.reduce((n, l) => n + (l.log_photos?.length ?? 0), 0);
  if (!sure && (data.length > 1 || photos > 0)) return { ok: true, ask: { visits: data.length, photos } };
  if (!(await deleteLogs(supabase, user.id, data as LogRow[]))) return { ok: false };
  return data.length > 1 || photos > 0 ? { ok: true } : { ok: true, back: takenOff(entityId, status, data[0] as unknown as OffRow) };
}

type OffRow = LogRow & {
  occurred_on: string | null; occurred_precision: string; rating: number | null; note: string | null; visibility: string; mode: string;
  fields: Record<string, unknown> | null; created_at: string; log_companions: { companion_name: string }[] | null; log_prices: Parameters<typeof priceOf>[0];
};
const takenOff = (entityId: string, status: TakenOff["status"], l: OffRow): TakenOff => ({
  entityId, status, on: l.occurred_on, precision: l.occurred_precision, rating: l.rating, note: l.note, visibility: l.visibility, mode: l.mode,
  fields: l.fields ?? {}, with: (l.log_companions ?? []).map((c) => c.companion_name), price: priceOf(l.log_prices), createdAt: l.created_at,
});

/** What a row gave up, to put back: whole logs, and what a visit said you saw there. */
export type RowOff = { logs: TakenOff[]; /** Other visits stay, so these are visits of their own again. */ beside: boolean; saw: { log: string; keys: string[] }[] };
export type TookOff = { ok: boolean; /** There is something to lose, or a choice to make: ask first. */ ask?: boolean; back?: RowOff };

/**
 * Takes logs of one thing off from a list. Without `ids` only a bare tick goes; anything else comes back as `ask`. `light`: while adding,
 * one log goes with its details too, as long as Undo can bring it back. `saw`: on a list of venues only visits for that count, and a visit
 * for something else as well stays, without it.
 */
export async function takeLogsOff(entityId: string, { ids = null, saw = null, light = false }: { ids?: string[] | null; saw?: string | null; light?: boolean } = {}): Promise<TookOff> {
  if (!idOk(entityId) || (saw !== null && !readSaw([saw]).length) || (ids !== null && (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every(idOk)))) return { ok: false };
  const { supabase, user } = await requireUser(`/e/${entityId}`);
  const { data, error } = await supabase.from("logs").select(`${LOG_COLS},log_photos(storage_path)`)
    .eq("user_id", user.id).eq("entity_id", Number(entityId)).eq("status", "logged").order("id", { referencedTable: "log_companions" });
  if (error) return { ok: false };
  const all = data as unknown as OffRow[], sawOf = (l: OffRow) => readSaw(l.fields?.saw);
  const here = all.filter((l) => !saw || !sawOf(l).length || sawOf(l).includes(saw)), photos = (l: OffRow) => l.log_photos?.length ?? 0;
  if (!here.length) { refresh(); return { ok: true }; }
  if (!ids) {
    const log = readLog(here[0] as unknown as Record<string, unknown>), bare = isBare({ ...log, private: false, fields: { ...log.fields, saw: null } });
    if (here.length > 1 || photos(here[0]) || !(bare || light)) return { ok: true, ask: true };
  }
  const go = ids ? here.filter((l) => ids.includes(String(l.id))) : here, stays = saw ? go.filter((l) => sawOf(l).length > 1) : [], gone = go.filter((l) => !stays.includes(l));
  for (const l of stays) {
    const { error: no } = await supabase.from("logs").update({ fields: { ...l.fields, saw: sawOf(l).filter((k) => k !== saw) }, updated_at: new Date().toISOString() }).eq("id", l.id).eq("user_id", user.id);
    if (no) { refresh(); return { ok: false }; }
  }
  if (gone.length && !(await deleteLogs(supabase, user.id, gone))) { refresh(); return { ok: false }; }
  refresh();
  const lost = gone.some(photos);
  return { ok: true, ...(!lost && { back: { logs: gone.map((l) => takenOff(entityId, "logged", l)), beside: all.length > 1, saw: stays.map((l) => ({ log: String(l.id), keys: sawOf(l) })) } }) };
}

/** Undo of `takeLogsOff()`. */
export async function putRowBack(b: RowOff): Promise<{ ok: boolean }> {
  if (!b || !Array.isArray(b.logs) || !Array.isArray(b.saw) || b.logs.length + b.saw.length > 1000) return { ok: false };
  let ok = true;
  for (const l of b.logs) ok = (await putBack(l, b.beside === true)).ok && ok;
  if (b.saw.length) {
    const { supabase, user } = await requireUser("/");
    for (const { log, keys } of b.saw) {
      const { data } = idOk(log) ? await supabase.from("logs").select("fields").eq("id", Number(log)).eq("user_id", user.id).maybeSingle() : { data: null };
      const { error } = data ? await supabase.from("logs").update({ fields: { ...(data.fields as object), saw: readSaw(keys) }, updated_at: new Date().toISOString() }).eq("id", Number(log)).eq("user_id", user.id) : { error: true };
      ok = !error && ok;
    }
    refresh();
  }
  return { ok };
}

/** Undo of `unlog()`: the same log again, also in its old place among logs without a date. `beside`: never into a tick that is there. */
export async function putBack(b: TakenOff, beside = false): Promise<{ ok: boolean }> {
  if (!b || !idOk(b.entityId)) return { ok: false };
  const { supabase, user } = await requireUser(`/e/${b.entityId}`);
  const { data, error } = await supabase.rpc("my_save_log", { p: {
    entity: b.entityId, log: null, status: b.status, on: b.on, precision: b.precision, rating: b.rating, note: b.note, visibility: b.visibility, mode: b.mode,
    fields: b.fields, with: b.with, price: b.price, another: beside === true,
  } });
  const id = (data as { id?: string } | null)?.id;
  if (error || !id) return { ok: false };
  const made = new Date(b.createdAt);
  if (made.getTime() < Date.now()) await supabase.from("logs").update({ created_at: b.createdAt }).eq("id", Number(id)).eq("user_id", user.id);
  refresh();
  return { ok: true };
}
