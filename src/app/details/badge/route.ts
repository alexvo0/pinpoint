import { NextResponse, type NextRequest } from "next/server";
import type { Finished } from "@/lib/finished";
import { createClient } from "@/lib/supabase/server";

/** A short list that moved because of one tick: how far it is now. */
export type Moved = { id: string; name: string; slug: string; done: number; total: number; category: string | null; icon: string | null; hue: string | null };
export type BadgeNews = { moved: Moved | null; /** Lists they finished since the last time this was asked. Each is told once. */ finished: Finished[] };

/** Asked by the device once a tick is saved (`src/components/waiting.tsx`), so no tick ever waits for it. A plain address, because actions wait for each other. Without a thing: whatever they finished in another way. */
export async function POST(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new NextResponse(null, { status: 403 });
  const e = request.nextUrl.searchParams.get("e") ?? "", id = /^\d{1,18}$/.test(e) ? Number(e) : null;
  const supabase = await createClient();
  const [moved, finished] = await Promise.all([id ? supabase.rpc("my_badge_of", { p_entity: id }) : null, supabase.rpc("my_finish", { p_entity: id })]);
  return NextResponse.json({ moved: (moved?.data ?? null) as Moved | null, finished: (finished.data ?? []) as Finished[] } satisfies BadgeNews, { headers: { "Cache-Control": "no-store" } });
}
