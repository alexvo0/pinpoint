import { NextResponse } from "next/server";
import { logForm } from "@/app/log-actions";

/**
 * What the details of one thing ask, with your last log of it. A plain address and not an action: right after a tick the page
 * is drawn again, and an action waits for that.
 */
export async function POST(request: Request) {
  const id = (await request.json().catch(() => null) as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return new NextResponse(null, { status: 400 });
  const form = await logForm(id).catch(() => null);
  return form ? NextResponse.json(form, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
