import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { LoadingRows } from "@/components/loading";
import { Invitation } from "@/components/profile/ask-friend";
import { getUser } from "@/lib/data";
import { getFriendsGet, getInviter, getShownProfile, listsToFollow } from "@/lib/profile";
import { APP_NAME, SITE_URL } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/i/[code]">): Promise<Metadata> {
  const who = await getInviter((await params).code);
  const title = who ? `Be friends with ${who.name}` : "Invitation", description = "You see each other\u2019s lists and ticks.";
  const images = who?.open ? [{ url: new URL(`/u/${who.username}/card`, SITE_URL).toString(), width: 1200, height: 630, alt: who.name }] : undefined;
  // Somebody's own link: search engines stay out, and other sites don't hear where somebody came from.
  return { title, description, openGraph: { title, description, siteName: APP_NAME, type: "website", images }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default function InvitePage({ params }: PageProps<"/i/[code]">) {
  return (
    <main className="mx-auto max-w-md px-5 pt-5">
      <Link href="/" className="font-display text-[21px] font-semibold lowercase tracking-[-0.03em] desk:hidden">{APP_NAME}</Link>
      <div className="mt-10"><Suspense fallback={<LoadingRows rows={3} className="mt-32" />}><Invited params={params} /></Suspense></div>
    </main>
  );
}

/** "Invite a friend": a link of its own, apart from the one to a profile. Also of somebody with a closed profile: then only their name and photo. */
async function Invited({ params }: Pick<PageProps<"/i/[code]">, "params">) {
  const { code } = await params, [who, user] = await Promise.all([getInviter(code), getUser()]);
  if (!who) return (
    <div className="grid justify-items-center gap-3 pt-14 text-center">
      <LinkBreak size={40} className="text-mut" aria-hidden />
      <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em]">This link doesn&rsquo;t work</h1>
      <p className="text-mut">Ask whoever sent it for a new one.</p>
    </div>
  );
  if (who.mine) redirect("/friends");
  if (who.state === "friends") redirect(`/u/${who.username}`);
  const [p, see] = await Promise.all([who.open ? getShownProfile(who.username).catch(() => null) : null, getFriendsGet()]);
  return <Invitation who={{ username: who.username, name: who.name, photo: who.photo }} code={code} signedIn={!!user} state={who.state} lists={p ? listsToFollow(p) : []} see={see} />;
}
