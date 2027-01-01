import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getList, getUser, getWent, listOpts } from "@/lib/data";
import { getOpen, type OpenList } from "@/lib/own-lists-data";
import { APP_NAME, SITE_URL } from "@/lib/site";
import { ListView } from "@/components/list-view";
import { SaveNow } from "@/components/open/open-ticking";
import { OpenForMe, OpenView } from "@/components/open/open-view";
import { oursInfo } from "@/components/open/ours";

type SP = Record<string, string | string[] | undefined>;
/** These say nothing about what of the list is on screen. */
const ASIDE = new Set(["t", "save"]);

/** The page of one list. What somebody made looks different to who doesn't follow it yet: a checklist with its maker on top. */
export async function ListPage({ slug, sp, at }: { slug: string; sp: SP; /** The address on screen, when a list somebody made has another one. */ at?: string }) {
  const user = await getUser(), plain = !Object.keys(sp).some((k) => !ASIDE.has(k));
  if (!user) {
    const open = await getOpen(slug);
    if (open && at && at !== open.path) {
      const kept = new URLSearchParams([...ASIDE].flatMap((k) => (typeof sp[k] === "string" ? [[k, sp[k] as string]] : []))).toString();
      redirect(`${open.path}${kept ? `?${kept}` : ""}`);
    }
    if (open) return <OpenView list={open} />;
  }
  const list = await getList(slug, { ...listOpts(sp), soon: true });
  if (!list) {
    // Merged into another one: old links lead there.
    const went = await getWent(slug);
    if (went) redirect(`/l/${went}`);
    notFound();
  }
  const theirs = list.about.by.kind === "person" && !list.mine && !list.left;
  if (user && theirs && sp.save === "1" && !list.onlyMe) return <SaveNow list={{ id: list.id, name: list.name, code: null }} />;
  if (user && theirs && plain && !list.followed && !list.onlyMe && !list.cut && list.more == null && !list.failed && list.total > 0) return <OpenForMe list={list} />;
  return <OursOrView list={list} save={!!user && !theirs && sp.save === "1"} />;
}

/** One of our lists, or a part of it as a list of its own. Without an account you tick first and sign in to keep it (Alex, 28 Dec 2026). */
export async function OursOrView({ list, save }: { list: NonNullable<Awaited<ReturnType<typeof getList>>>; /** Back from signing in. */ save: boolean }) {
  if (save && list.about.by.kind !== "person" && !list.left) return <SaveNow list={{ id: list.id, name: list.own?.name ?? list.name, code: null, part: list.own?.part?.can ? list.own.part.id : null }} />;
  return <ListView list={list} ours={await oursInfo(list)} />;
}

/** How a list looks in a chat or a post: its name and maker, one line, and its picture. */
export function openMeta(l: OpenList, picture: string): Metadata {
  const title = `${l.name}, by ${l.by}`, description = l.description ?? `${l.page.total.toLocaleString("en")} to tick off`;
  const images = [{ url: new URL(picture, SITE_URL).toString(), width: 1200, height: 630, alt: l.name }];
  return { title: l.name, description, openGraph: { title, description, siteName: APP_NAME, type: "website", images }, twitter: { card: "summary_large_image", title, description, images } };
}
export async function listMeta(slug: string, name: () => Promise<string | null>): Promise<Metadata> {
  const open = await getOpen(slug).catch(() => null);
  return open ? { ...openMeta(open, `/l/${slug}/picture`), alternates: { canonical: open.path } } : { title: (await name()) ?? "List" };
}
