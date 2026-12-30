"use server";

import { updateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BEEN } from "@/lib/been";
import { EXPLORE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Removes every file in your own folder of a bucket. False when something is left. */
async function emptyFolder(supabase: Supabase, bucket: string, folder: string): Promise<boolean> {
  const files = supabase.storage.from(bucket);
  for (let round = 0; round < 50; round++) {
    const { data, error } = await files.list(folder, { limit: 100 });
    if (error) return false;
    if (!data.length) return true;
    // The photos of each log have a folder of their own, which goes by itself once it is empty.
    const inside = data.filter((f) => !f.id), here = data.filter((f) => f.id).map((f) => `${folder}/${f.name}`);
    for (const f of inside) if (!(await emptyFolder(supabase, bucket, `${folder}/${f.name}`))) return false;
    if (!here.length) continue;
    const { data: gone, error: failed } = await files.remove(here);
    if (failed || !gone?.length) return false;
  }
  return false;
}

/**
 * Deletes your account for good, after you typed your username. The photos go first: once the account is gone nobody
 * may touch those files any more, so when one stays behind we stop and you can try again.
 */
export async function deleteAccount(typed: string): Promise<{ ok: false; message: string }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  if (typeof id !== "string") redirect("/login?next=/settings");

  const { data: me } = await supabase.from("profiles").select("username,role").eq("id", id).maybeSingle();
  if (!me || typeof typed !== "string" || typed.trim().replace(/^@/, "").toLowerCase() !== me.username.toLowerCase()) return { ok: false, message: "That is not your username." };
  if (me.role === "admin") return { ok: false, message: "An admin account can’t be deleted here." };

  const emptied = await Promise.all([emptyFolder(supabase, "log-photos", id), emptyFolder(supabase, "list-photos", id), emptyFolder(supabase, "avatars", id)]);
  if (emptied.includes(false)) return { ok: false, message: "Your photos could not be removed, so nothing else was. Please try again." };
  const { error } = await supabase.rpc("my_delete_account");
  if (error) return { ok: false, message: "Your account could not be deleted. Please try again." };

  updateTag(EXPLORE);
  // Only this device: the server no longer knows the account.
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(BEEN);
  redirect("/login?bye=1");
}
