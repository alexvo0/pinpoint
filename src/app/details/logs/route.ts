import { NextResponse } from "next/server";
import { LOG_COLS, readLog, type EntityLog } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

/** One of your logs, as the question before it goes shows it. */
export type LogToGo = EntityLog & { photos: number; pictures: string[] };

/** All your logs of one thing, newest first: what somebody is about to take off a list. */
export async function POST(request: Request) {
  const id = (await request.json().catch(() => null) as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return new NextResponse(null, { status: 400 });
  const db = await createClient(), { data: claims } = await db.auth.getClaims(), me = claims?.claims?.sub;
  if (typeof me !== "string") return new NextResponse(null, { status: 401 });
  const { data, error } = await db.from("logs").select(`${LOG_COLS},log_photos(storage_path,position)`).eq("user_id", me).eq("entity_id", Number(id)).eq("status", "logged")
    .order("occurred_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  if (error) return new NextResponse(null, { status: 503 });
  const rows = data as unknown as (Record<string, unknown> & { log_photos: { storage_path: string; position: number }[] | null })[];
  const files = rows.map((r) => [...r.log_photos ?? []].sort((a, b) => a.position - b.position).map((p) => p.storage_path));
  const some = files.flatMap((f) => f.slice(0, 3));
  const { data: signed } = some.length ? await db.storage.from("log-photos").createSignedUrls(some, 3600) : { data: [] };
  const at = new Map(some.map((p, i) => [p, signed?.[i]?.signedUrl]));
  const logs: LogToGo[] = rows.map((r, i) => ({ ...readLog(r), photos: files[i].length, pictures: files[i].slice(0, 3).flatMap((p) => at.get(p) || []) }));
  return NextResponse.json(logs, { headers: { "Cache-Control": "private, no-store" } });
}
