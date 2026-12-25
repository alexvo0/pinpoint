import { NextResponse } from "next/server";
import { getUser } from "@/lib/data";
import { knownPlaces } from "@/lib/known-places";
import { getNearSpot } from "@/lib/nearby";

/**
 * Places while somebody types on a list of their own, out of our own files (src/lib/known-places.ts): no word goes to anybody
 * else. A plain address and not an action, because actions wait for each other. The words come in the body, not in the address.
 */
export async function POST(request: Request) {
  if (!(await getUser())) return new NextResponse(null, { status: 401 });
  const body = await request.json().catch(() => null) as { q?: unknown; list?: unknown } | null;
  const q = String(body?.q ?? "").trim().slice(0, 80), list = String(body?.list ?? "").slice(0, 120);
  if (q.length < 3) return NextResponse.json([]);
  try {
    return NextResponse.json(await knownPlaces(q, list, await getNearSpot().catch(() => null)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error(e);
    return new NextResponse(null, { status: 503 });
  }
}
