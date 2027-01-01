import { NextResponse, type NextRequest } from "next/server";
import { getNearYou } from "@/lib/data";

/** What is close by on a catalogue and not logged yet. Asked once the page stands there, only when somebody has a few things on it. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams, list = q.get("l") ?? "";
  const rows = /^\d{1,18}$/.test(list) ? await getNearYou(list, q.get("runs") === "1").catch(() => []) : [];
  return NextResponse.json(rows, { headers: { "Cache-Control": "private, no-store" } });
}
