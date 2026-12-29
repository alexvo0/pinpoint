import type { NextRequest } from "next/server";
import { publicClient } from "@/lib/supabase/public";

/** How long screens took on this phone (src/lib/pace.ts): numbers only, and passed on without who sent them. */
export async function POST(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response(null, { status: 403 });
  const text = await request.text();
  if (text.length > 4000) return new Response(null, { status: 413 });
  try { await publicClient().rpc("note_pace", { p: JSON.parse(text) }); } catch { /* counting never matters to who waits */ }
  return new Response(null, { status: 204 });
}
