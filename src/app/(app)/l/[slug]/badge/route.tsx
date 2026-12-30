import { badgePicture } from "@/lib/badge-picture";
import { getList, getUser } from "@/lib/data";
import { FACT } from "@/lib/list-parts";

/** The picture of a badge you have, to share: of a list, or with `?part=` or `?fact=` of a part of it. */
export async function GET(req: Request, { params }: RouteContext<"/l/[slug]/badge">) {
  const q = new URL(req.url).searchParams, part = q.get("part") ?? undefined, fact = q.get("fact") ?? undefined;
  const { slug } = await params;
  const list = (await getUser()) && (!fact || FACT.test(fact)) ? await getList(slug, { part, fact, own: !!(part || fact), all: true, soon: true }).catch(() => null) : null;
  if (!list?.finished) return new Response("Not found", { status: 404 });
  // What they finished: something that came after isn't on the badge.
  const b = list.badge;
  return badgePicture({ name: list.own?.name ?? list.name, category: list.categoryKey, look: list.look, count: Math.min(list.count.done, b?.had ?? list.count.done), year: b?.year ?? null, from: b?.from ?? null, to: b?.to ?? null, paid: list.paid });
}
