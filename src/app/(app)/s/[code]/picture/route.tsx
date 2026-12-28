import { listPicture } from "@/lib/list-picture";
import { getShared } from "@/lib/own-lists-data";

/** The picture beside a secret link. It is gone when the link is off. */
export async function GET(_: Request, { params }: RouteContext<"/s/[code]/picture">) {
  const list = await getShared((await params).code).catch(() => null);
  return list ? listPicture(list, false) : new Response("Not found", { status: 404 });
}
