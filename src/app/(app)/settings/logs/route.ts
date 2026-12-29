import { NextResponse, type NextRequest } from "next/server";
import { getRatingOutOf } from "@/lib/data";
import { logsFile, wayRow, type ExportedLog } from "@/lib/logs-file";
import { APP_NAME } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

const PAGE = 1000;

/** Everything you logged, as a spreadsheet to keep. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (typeof data?.claims?.sub !== "string") return NextResponse.redirect(new URL("/login?next=/settings", request.url));

  const defs = supabase.from("log_field_defs").select("key,label").then((r) => r);
  const outOf = getRatingOutOf();
  const logs: ExportedLog[] = [];
  for (let last = "0"; ;) {
    const { data: page, error } = await supabase.rpc("my_logs_export", { p_after: last, p_limit: PAGE });
    // Half a file would look like all of it.
    if (error) return new NextResponse("Your logs could not be read. Please try again.", { status: 500 });
    logs.push(...(page as ExportedLog[]));
    if (page.length < PAGE) break;
    last = page[page.length - 1].id;
  }
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await supabase.from("way_ticks").select("way,created_at,occurred_on,occurred_precision,note,way_photos(id),entities(canonical_name,lat,lng,entity_types(name))").order("created_at").order("entity_id").range(from, from + PAGE - 1);
    if (error) return new NextResponse("Your logs could not be read. Please try again.", { status: 500 });
    type Row = Omit<Parameters<typeof wayRow>[0], "name" | "category" | "lat" | "lng"> & { entities: { canonical_name: string; lat: number | null; lng: number | null; entity_types: { name: string } } | null };
    logs.push(...(page as unknown as Row[]).flatMap(({ entities: e, ...w }) => (e ? [wayRow({ ...w, name: e.canonical_name, category: e.entity_types.name, lat: e.lat, lng: e.lng })] : [])));
    if (page.length < PAGE) break;
  }
  const labels = Object.fromEntries(((await defs).data ?? []).map((d) => [d.key, d.label]));
  const file = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-logs-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new NextResponse(logsFile(logs, labels, await outOf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
