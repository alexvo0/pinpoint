import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** What "Remove all my ticks" would do to a list, and what was taken off it before and can still come back. */
export type ListTicks = {
  /** Things, and your logs of them. */ n: number; visits: number; rated: number; dated: number; noted: number; photos: number;
  /** Ticked through another log, so these stay. */ stay: number; /** Lists you follow where the count goes down. */ less: { name: string; n: number }[];
  back: { id: string; n: number; until: string }[];
};

/** Asked when somebody opens the three dots of a list. A plain address, because actions wait for each other. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams, list = q.get("list") ?? "", part = q.get("part"), fact = q.get("fact");
  if (!/^\d{1,18}$/.test(list) || (part && !/^\d{1,18}$/.test(part)) || (fact && fact.length > 200)) return new NextResponse(null, { status: 400 });
  const { data, error } = await (await createClient()).rpc("my_list_ticks", { p_list: Number(list), p_part: part ? Number(part) : null, p_fact: fact || null });
  if (error) return new NextResponse(null, { status: error.code === "42501" ? 401 : 503 });
  return NextResponse.json(data as ListTicks, { headers: { "Cache-Control": "private, no-store" } });
}
