import type { NextRequest } from "next/server";

/** Search is in Explore. This address stays for old links and icons on a home screen. */
export function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams, p = new URLSearchParams({ find: from.get("q") ?? "" });
  if (from.get("c")) p.set("c", from.get("c")!);
  return new Response(null, { status: 307, headers: { Location: `/explore?${p}` } });
}
