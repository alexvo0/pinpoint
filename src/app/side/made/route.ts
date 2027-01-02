import { NextResponse } from "next/server";
import { getUser } from "@/lib/data";
import { getMadeCount } from "@/lib/own-lists-data";

/** How many lists you made and what there is to do on them, for the left column of a computer and the menu on a phone. Asked after the page. */
export async function GET() {
  const got = (await getUser()) ? await getMadeCount() : { lists: 0, todo: 0 };
  return got ? NextResponse.json(got, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
