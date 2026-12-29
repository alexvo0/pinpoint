import { NextResponse, type NextRequest } from "next/server";
import type { SaveResult } from "@/app/actions";
import { LOG_COLS, readLog } from "@/lib/data";
import { cleanLog, type LogInput } from "@/lib/log-input";
import { createClient } from "@/lib/supabase/server";

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const say = (r: SaveResult) => NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });

/**
 * Changes only these details of a log of yours: a field that is null comes off, what isn't named stays. A plain address and not
 * an action, because that only answers together with the whole page drawn again, and the next detail waits for it.
 */
export async function POST(request: NextRequest) {
  // Only from our own pages.
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || !request.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 403 });
  const { log, entity, more } = (await request.json().catch(() => null) ?? {}) as { log?: unknown; entity?: unknown; more?: Partial<LogInput> | null };
  if (!isId(log) || !isId(entity) || !more || typeof more !== "object") return new NextResponse(null, { status: 400 });
  const db = await createClient(), { data: claims } = await db.auth.getClaims(), me = claims?.claims?.sub;
  if (typeof me !== "string") return new NextResponse(null, { status: 401 });
  const { data, error } = await db.from("logs").select(LOG_COLS).eq("id", Number(log)).eq("user_id", me).eq("entity_id", Number(entity)).maybeSingle();
  if (error) return say({ ok: false });
  if (!data) return say({ ok: false, refused: true, error: "This log is gone." });
  const l = readLog(data as Record<string, unknown>);
  const row = cleanLog({
    status: "logged", year: l.year, month: l.month, day: l.day, rating: l.rating, note: l.note, private: l.private, mode: l.mode, companions: l.companions, price: l.price,
    ...more, another: false, fields: { ...l.fields, ...more.fields },
  });
  const saved = (await db.rpc("my_save_log", { p: { entity, log, ...row } })).data as { id?: string; error?: string } | null;
  return say(saved?.id && !saved.error ? { ok: true, id: saved.id } : { ok: false });
}
