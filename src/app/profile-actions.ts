"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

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
  revalidatePath("/", "layout");
  return { ok: true };
}

/** What people who are not you may see: only counts and pins, or all your lists too. */
export async function setShowLists(show: boolean): Promise<Result> {
  const { supabase, user } = await requireUser("/settings");
  const { data, error } = await supabase.from("profiles")
    .update({ show_lists: show === true, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error || !data?.length) return { ok: false };
  revalidatePath("/", "layout");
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
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveProfile(input: { name: string; username: string; bio: string }): Promise<Result> {
  const name = String(input.name ?? "").trim().slice(0, 60);
  const username = String(input.username ?? "").trim().toLowerCase();
  const bio = String(input.bio ?? "").trim().slice(0, 160);
  if (!name) return { ok: false, error: "Fill in a name." };
  if (!/^[a-z0-9][a-z0-9_]{2,29}$/.test(username)) return { ok: false, error: "A username has 3 to 30 letters, numbers or underscores." };
  const { supabase, user } = await requireUser("/settings");
  const { data, error } = await supabase.from("profiles")
    .update({ display_name: name, username, bio: bio || null, updated_at: new Date().toISOString() }).eq("id", user.id).select("id");
  if (error?.code === "23505") return { ok: false, error: "That username is taken." };
  if (error || !data?.length) return { ok: false, error: "That didn't save. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}
