import { NextResponse, type NextRequest } from "next/server";
import { getAskAfter } from "@/lib/data";

/** Asked once after the plus closes: a list to follow for what was logged there (`?e=1,2`, the last three). A plain address, because actions wait for each other. */
export async function GET(request: NextRequest) {
  const things = (request.nextUrl.searchParams.get("e") ?? "").split(",").filter((x) => /^\d{1,18}$/.test(x)).slice(-3);
  return NextResponse.json(await getAskAfter(things).catch(() => null), { headers: { "Cache-Control": "private, no-store" } });
}
