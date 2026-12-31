import "server-only";
import { photoUrl } from "@/lib/images";
import { createClient } from "@/lib/supabase/server";

export type WelcomeAsk = { /** False: they came in by email and never said their name. */ named: boolean; name: string; username: string; photo: string | null };

/** What Home still asks of somebody new, or null. A failure never shows. */
export async function getWelcome(): Promise<WelcomeAsk | null> {
  const { data } = await (await createClient()).rpc("my_home_welcome");
  if (!data) return null;
  const { avatar, ...w } = data as Omit<WelcomeAsk, "photo"> & { avatar: string | null };
  return { ...w, photo: photoUrl(avatar) };
}
