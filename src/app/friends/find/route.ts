import { NextResponse } from "next/server";
import { findPeople } from "@/lib/profile";

/** People by name, while somebody types on Friends. A plain address and not an action, because actions wait for each other. The words come in the body, not in the address. */
export async function POST(request: Request) {
  const q = (await request.json().catch(() => null) as { q?: unknown } | null)?.q;
  if (typeof q !== "string") return new NextResponse(null, { status: 400 });
  const got = await findPeople(q.trim().slice(0, 60)).catch(() => null);
  return got ? NextResponse.json(got, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
