import "server-only";
import { cache } from "react";
import { daysAgo } from "@/lib/about";
import { getUser } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { createClient } from "@/lib/supabase/server";
import { todayHere } from "@/lib/today";

export type Notice = { id: string; kind: "approved" | "declined" | "taken_down" | "followers" | "suggested" | "joined" | "invited" | "used" | "not_used" | "given" | "visual" | "left_off" | "moved" | "renewed"; /** Of a new version of a list: how many of it they have, and how that is counted. */ been?: number; category?: string | null; word?: string | null; n: number; /** The place that was left off. */ thing: string | null; /** Why a list was not approved. */ reason: string | null; list: { id: string; name: string; slug: string } };
/** They closed the question for a photo and a username. */ type OwnProfile = { kind: "profile"; id: string };
type Said = { /** "Yesterday" */ when: string; /** Of the last seven days. */ week: boolean; /** Not seen before. */ fresh: boolean };
export type News = Said & ({ kind: "yes"; id: string; username: string; name: string; photo: string | null } | OwnProfile | Notice);
export type Asks = { username: string; name: string; photo: string | null; /** Their page opens for you. */ page: boolean; fresh: boolean; /** How many friends you share. */ common: number };

/** The number on the bell: what you haven't seen. Once per request, because the tabs show it too. */
export const getNewsCount = cache(async (): Promise<number> => {
  if (!(await getUser())) return 0;
  const { data } = await (await createClient()).rpc("my_news_count");
  return (data as number | null) ?? 0;
});

/** Behind the bell: who waits for your answer, and the news of a month, newest first. `at` says until when, for newsSeen(). */
export async function getNews(): Promise<{ at: string; asks: Asks[]; news: News[] } | null> {
  const { data, error } = await (await createClient()).rpc("my_news");
  if (error || !data) return null;
  // Only now: the time is not to be read while the page is still prepared.
  const today = await todayHere();
  type Raw = { at: string; asks: (Omit<Asks, "photo"> & { avatar: string | null })[]; news: (News & { at: string; avatar?: string | null })[] };
  const { at, asks, news } = data as Raw;
  return {
    at,
    asks: asks.map(({ avatar, ...a }) => ({ ...a, name: a.name || a.username, photo: photoUrl(avatar) })),
    news: news.map(({ at: day, avatar, ...x }) => {
      const said = { when: daysAgo(day.slice(0, 10), today), week: Date.parse(today) - Date.parse(day.slice(0, 10)) < 7 * 86_400_000 };
      return x.kind === "yes" ? { ...x, ...said, name: x.name || x.username, photo: photoUrl(avatar ?? null) } : { ...x, ...said };
    }),
  };
}
