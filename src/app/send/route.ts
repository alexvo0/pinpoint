import { after, NextResponse, type NextRequest } from "next/server";
import { cleanLog, type LogInput } from "@/lib/log-input";
import { asFollowed, finishedBy, type Progress } from "@/lib/moved";
import { isWay } from "@/lib/ways";
import { createClient } from "@/lib/supabase/server";

/** later: try again. refused: sending it again won't help. kept: it could not be taken back any more. */
export type SendAnswer =
  | { state: "saved"; /** Not for a tick that is no log. */ id?: string; moved: Progress[]; finished: string | null }
  | { state: "taken_back" | "kept" | "signin" | "later" }
  | { state: "refused"; why: string };

const KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const say = (a: SendAnswer) => NextResponse.json(a, { headers: { "Cache-Control": "no-store" } });
const GONE = "This isn\u2019t in the app any more.";

/**
 * Where a device sends a log that waited (src/lib/waiting.ts). A plain address, not a server action: those change with every
 * version of the app, and a log may have waited since an older one.
 */
export async function POST(request: NextRequest) {
  // Only from our own pages.
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || !request.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 403 });
  const w = await request.json().catch(() => null) as { key?: unknown; user?: unknown; entity?: unknown; at?: unknown; back?: unknown; log?: unknown; way?: unknown } | null;
  if (!w || typeof w.key !== "string" || !KEY.test(w.key)) return say({ state: "refused", why: "This log can\u2019t be read." });

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims?.sub;
  // Never under somebody else's name: another account may have signed in on this device since.
  if (typeof me !== "string" || me !== w.user) return say({ state: "signin" });

  if (w.back === true) {
    const { data, error } = await supabase.rpc("my_take_back", { p_key: w.key });
    if (error) return say({ state: "later" });
    after(async () => { await supabase.rpc("recompute_my_progress"); });
    return say({ state: data === "kept" ? "kept" : "taken_back" });
  }
  if (typeof w.entity !== "string" || !/^\d{1,18}$/.test(w.entity)) return say({ state: "refused", why: GONE });
  const at = typeof w.at === "number" && w.at > 0 && w.at <= Date.now() ? new Date(w.at).toISOString() : null;
  const { data, error } = await supabase.rpc("my_send_log", {
    p_key: w.key, p_entity: Number(w.entity), p_at: at, p_log: w.log && typeof w.log === "object" ? cleanLog(w.log as Omit<LogInput, "entityId">) : null,
    ...(isWay(w.way) ? { p_way: w.way } : {}),
  });
  if (error) {
    // 22 and 23: the database read it and says no, now and next time. Anything else may pass.
    if (/^2[23]/.test(error.code ?? "")) return say({ state: "refused", why: error.code === "23503" ? GONE : "This log can\u2019t be saved like this." });
    return say({ state: "later" });
  }
  const saved = data as { state: string; id?: string; error?: string; moved?: Progress[] };
  if (saved.state === "refused") return say({ state: "refused", why: saved.error === "logged" ? "You have logged this already." : GONE });
  if (saved.state === "taken_back") return say({ state: "taken_back" });
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  // Its names are only for the message; the log is in, whatever happens here.
  const moved = await asFollowed(supabase, me, saved.moved ?? []).catch(() => saved.moved ?? []);
  return say({ state: "saved", id: saved.id, moved, finished: finishedBy(moved) });
}
