import { NextResponse } from "next/server";
import { category } from "@/lib/categories";
import { getRatingOutOf, getUser } from "@/lib/data";
import { branchOut } from "@/lib/missing-words";
import type { Way } from "@/lib/ways";
import { createClient } from "@/lib/supabase/server";

type Raw = { things: [string, string, string, number, number | null, number | null, string | null, Way | null][]; types: Record<string, { repeatable: boolean; rating: boolean }>; left: string[] };

/**
 * What public/offline.html offers to log: the things on the lists you follow. The browser keeps the answer on the device
 * (src/components/waiting.tsx) and throws it away when you sign out.
 */
export async function GET() {
  const user = await getUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const [{ data, error }, outOf] = await Promise.all([(await createClient()).rpc("my_offline_things"), getRatingOutOf()]);
  if (error || !data) return new NextResponse(null, { status: 503 });
  const d = data as Raw;
  return NextResponse.json({
    user: user.id, outOf, left: d.left,
    types: Object.fromEntries(Object.entries(d.types).map(([key, t]) => [key, { ...t, label: category(key).label }])),
    things: d.things.map(([id, name, type, done, lat, lng, street, way]) => [id, branchOut(type, name, street), type, done, lat, lng, ...(way ? [way] : [])]),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
