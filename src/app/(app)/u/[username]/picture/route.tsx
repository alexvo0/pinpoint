import { getPinnedFacts, getProfile, getShownProfile } from "@/lib/profile";
import { pinned } from "@/lib/profile-layout";
import { profileStory } from "@/lib/profile-picture";

/** A profile as a picture for a story, as everybody sees it: `?look=light`, else dark. A closed profile has no such page, so there its owner gets their own counts and pins. */
export async function GET(req: Request, { params }: RouteContext<"/u/[username]/picture">) {
  const { username } = await params;
  const [p, facts] = await Promise.all([getShownProfile(username, "public").then((x) => x ?? getProfile(username)).catch(() => null), getPinnedFacts(username, true)]);
  if (!p) return new Response("Not found", { status: 404 });
  return profileStory(p, pinned(p.lists, facts, p.layout.pins), new URL(req.url).searchParams.get("look") === "light" ? "light" : "dark");
}
