import { getUser } from "@/lib/data";
import { getPreview } from "@/lib/own-lists-data";
import { storyPicture } from "@/lib/story-picture";

/** A picture of your own list for a story: `?kind=boxes` with the names, else the cover. */
export async function GET(req: Request, { params }: RouteContext<"/make/[id]/story">) {
  const { id } = await params;
  const list = /^\d{1,18}$/.test(id) && (await getUser()) ? await getPreview(id).catch(() => null) : null;
  return list ? storyPicture(list, new URL(req.url).searchParams.get("kind") === "boxes" ? "boxes" : "cover") : new Response("Not found", { status: 404 });
}
