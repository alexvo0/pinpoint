import { NextResponse, type NextRequest } from "next/server";
import { sharedRpc } from "@/lib/shared";
import { unproject } from "@/lib/geo";
import type { Points } from "@/lib/points";

/**
 * A rough picture of a list with more than 4,000 places, [lng, lat, how many] per square: what its map shows from far to somebody
 * who ticked nothing on it. The same for everybody, so only of lists that everybody can see.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams, list = q.get("list") ?? "", part = q.get("part"), fact = q.get("fact");
  if (!/^\d{1,18}$/.test(list) || (part && !/^\d{1,18}$/.test(part)) || (fact && fact.length > 100)) return new NextResponse(null, { status: 400 });
  const all = await sharedRpc("my_list_points", { p_list_id: Number(list), p_part: part ? Number(part) : null, p_max: 4000, ...(fact ? { p_fact: fact } : {}) })
    .catch(() => null) as Points | null;
  if (!all) return new NextResponse(null, { status: 503 });
  return NextResponse.json(all.grouped ? all.points.map(([x, y, , n]) => [...unproject(x, y).map((d) => Math.round(d * 100) / 100), n]) : [],
    { headers: { "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" } });
}
