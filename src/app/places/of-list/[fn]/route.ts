import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** What the map, and ticking without an account, ask while the page is open. Nothing here says more than the database would to the same person. */
const ASKED = new Set(["my_list_map", "list_map_view", "my_list_things", "my_list_page"]);

/** The same question as to the database, for a list whose things are mostly in files (src/lib/shelf): only the server puts those in between. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ fn: string }> }) {
  const { fn } = await params, args = Number(request.headers.get("content-length") ?? 0) > 20_000 ? null : await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!ASKED.has(fn) || !args || typeof args !== "object" || !Number.isSafeInteger(args.p_list_id)) return new NextResponse(null, { status: 400 });
  const { data, error } = await (await createClient()).rpc(fn, args);
  return error ? new NextResponse(null, { status: 503 }) : NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
