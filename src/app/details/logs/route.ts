import { NextResponse } from "next/server";
import { LOG_COLS, readLog, readWay, type EntityLog } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { readSaw } from "@/lib/venues";
import { isWay } from "@/lib/ways";

/** One of your logs, as the question before it goes shows it. */
export type LogToGo = EntityLog & { /** How many, and a link to the first three. */ photos: number; pictures: string[] };
type File = { storage_path: string; position: number };

/**
 * Your logs of one thing, the last visit first: what can be taken off a list. With `saw` only the visits that count on such a list of
 * venues, with `way` what was filled in for something spotted. A plain address, because an action waits for the page.
 */
export async function POST(request: Request) {
  const { id, saw, way } = (await request.json().catch(() => null) ?? {}) as { id?: unknown; saw?: unknown; way?: unknown };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id) || (saw != null && !readSaw([saw]).length) || (way != null && !isWay(way))) return new NextResponse(null, { status: 400 });
  const db = await createClient(), { data: claims } = await db.auth.getClaims(), me = claims?.claims?.sub;
  if (typeof me !== "string") return new NextResponse(null, { status: 401 });
  let logs: { log: EntityLog; files: string[] }[];
  if (isWay(way)) {
    const got = await readWay(db, id, way);
    if (got === undefined) return new NextResponse(null, { status: 503 });
    logs = got ? [{ log: got.log, files: got.photos.map((p) => p.path) }] : [];
  } else {
    const { data, error } = await db.from("logs").select(`${LOG_COLS},log_photos(storage_path,position)`).eq("user_id", me).eq("entity_id", Number(id)).eq("status", "logged")
      .order("occurred_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
    if (error) return new NextResponse(null, { status: 503 });
    logs = (data as unknown as (Record<string, unknown> & { log_photos: File[] | null })[])
      .map((r) => ({ log: readLog(r), files: [...r.log_photos ?? []].sort((a, b) => a.position - b.position).map((p) => p.storage_path) }));
    if (typeof saw === "string") logs = logs.filter(({ log }) => { const s = readSaw(log.fields.saw); return !s.length || s.includes(saw); });
  }
  const some = logs.flatMap((l) => l.files.slice(0, 3));
  const { data: signed } = some.length ? await db.storage.from("log-photos").createSignedUrls(some, 3600) : { data: [] };
  const at = new Map(some.map((p, i) => [p, signed?.[i]?.signedUrl]));
  const answer: LogToGo[] = logs.map(({ log, files }) => ({ ...log, photos: files.length, pictures: files.slice(0, 3).flatMap((p) => at.get(p) || []) }));
  return NextResponse.json(answer, { headers: { "Cache-Control": "private, no-store" } });
}
