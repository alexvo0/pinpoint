import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/** "It had a star when I went": logs it when it isn't yet, and keeps it on that list for them. A plain address, because actions wait for each other. */
export async function POST(request: NextRequest) {
  // Only from our own pages.
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || !request.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 403 });
  const { list, entity } = (await request.json().catch(() => null) ?? {}) as { list?: unknown; entity?: unknown };
  if (!isId(list) || !isId(entity)) return new NextResponse(null, { status: 400 });
  const { data, error } = await (await createClient()).rpc("my_had", { p_list: Number(list), p_entity: Number(entity) });
  return new NextResponse(null, { status: error ? 503 : data ? 204 : 409 });
}
