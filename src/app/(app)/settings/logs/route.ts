import { NextResponse, type NextRequest } from "next/server";
import { getRatingOutOf } from "@/lib/data";
import { logsFile, type ExportedLog } from "@/lib/logs-file";
import { APP_NAME } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

const PAGE = 1000;

/** Everything you logged, as a spreadsheet to keep. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (typeof data?.claims?.sub !== "string") return NextResponse.redirect(new URL("/login?next=/settings", request.url));

  const defs = supabase.from("log_field_defs").select("key,label");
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
