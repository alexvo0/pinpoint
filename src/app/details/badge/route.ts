import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** A short list that moved because of one tick: how far it is now. */
export type Moved = { id: string; name: string; slug: string; done: number; total: number; category: string | null; icon: string | null; hue: string | null };

/** Asked by the device once a tick is saved (`src/components/waiting.tsx`), so no tick ever waits for it. A plain address, because actions wait for each other. */
export async function GET(request: NextRequest) {
  const e = request.nextUrl.searchParams.get("e") ?? "";
  const { data } = /^\d{1,18}$/.test(e) ? await (await createClient()).rpc("my_badge_of", { p_entity: Number(e) }) : { data: null };
  return NextResponse.json((data ?? null) as Moved | null, { headers: { "Cache-Control": "no-store" } });
}
