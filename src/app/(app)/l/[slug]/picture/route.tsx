import { listPicture } from "@/lib/list-picture";
import { getOpen } from "@/lib/own-lists-data";

/** The picture beside a link to a public list that somebody made. */
export async function GET(_: Request, { params }: RouteContext<"/l/[slug]/picture">) {
  const list = await getOpen((await params).slug).catch(() => null);
  return list ? listPicture(list, true) : new Response("Not found", { status: 404 });
}
