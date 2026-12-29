import { NextResponse } from "next/server";
import { getHeld } from "@/lib/own-lists-data";

/** Who a list of your own is still for, asked as soon as you start swiping it. A plain address, because actions wait for each other. */
export async function POST(request: Request) {
  const id = (await request.json().catch(() => null) as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return new NextResponse(null, { status: 400 });
  const held = await getHeld(id).catch(() => null);
  return held ? NextResponse.json(held, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
