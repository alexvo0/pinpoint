import { NextResponse } from "next/server";
import { getUser } from "@/lib/data";
import { mayAsk } from "@/lib/limit";
import { liveOn, livePlaces } from "@/lib/live-places";
import { asMissing, listOf } from "@/lib/missing";
import { askMap } from "@/lib/missing-words";

const own = { headers: { "Cache-Control": "private, no-store" } }, OFF = () => NextResponse.json(null, own);

/**
 * The map while somebody types: places and addresses, or with a list what can go on that list. Null when it can't be asked now, and
 * then the button "Search the map" is there. A plain address and not an action, because actions wait for each other.
 */
export async function POST(request: Request) {
  if (!liveOn()) return OFF();
  const body = await request.json().catch(() => null) as { q?: unknown; list?: unknown } | null;
  const q = String(body?.q ?? "").replace(/\s+/g, " ").trim().slice(0, 100), list = typeof body?.list === "string" && /^\d{1,18}$/.test(body.list) ? body.list : null;
  if (!(await getUser())) return new NextResponse(null, { status: 401 });
  if (q.length < 3) return NextResponse.json([], own);
  // Enough for somebody who adds ten in a row; the free questions of a day are for everybody.
  if (!(await mayAsk("live places", 40))) return OFF();
  const of = list ? await listOf(list) : null;
  if (list && (!of || of.named)) return NextResponse.json([], own);
  const found = await livePlaces(of ? askMap(of.kind, q) : q, of ? (of.kind === "city" ? "city" : "amenity") : null);
  return found ? NextResponse.json(list ? await asMissing(list, of!.kind, found) : found, own) : OFF();
}
