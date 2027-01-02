import { NextResponse } from "next/server";
import { getHomeLists, getUser } from "@/lib/data";
import { sideRows } from "@/lib/side";

/** Your lists for the left column of a computer. Asked once the page itself stands there, so no page waits for it, and never by a phone. */
export async function GET() {
  if (!(await getUser())) return NextResponse.json([], { headers: { "Cache-Control": "private, no-store" } });
  const got = await getHomeLists().then(async ({ lists, themes, layout, numbers }) => sideRows(lists, themes, layout, (await numbers).counts), () => null);
  return got ? NextResponse.json(got, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
