import { getPinnedFacts, getShownProfile } from "@/lib/profile";
import { pinned } from "@/lib/profile-layout";
import { profileCard } from "@/lib/profile-picture";

/** The picture of a link to a profile. It may be kept by whoever asks, so only what somebody without an account sees, whoever is signed in. */
export async function GET(_: Request, { params }: RouteContext<"/u/[username]/card">) {
  const { username } = await params;
  const [p, facts] = await Promise.all([getShownProfile(username, "public").catch(() => null), getPinnedFacts(username, true)]);
  return p ? profileCard(p, pinned(p.lists, facts, p.layout.pins)) : new Response("Not found", { status: 404 });
}
