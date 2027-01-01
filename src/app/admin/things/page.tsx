import type { Metadata } from "next";
import Link from "next/link";
import { findThings, getHistory, getLacking, PAGE } from "@/lib/admin";
import { category } from "@/lib/categories";
import { AdminPage } from "@/components/admin/wait";
import { QuerySearch } from "@/components/admin/query-search";
import { HistoryRows } from "@/components/admin/history-rows";
import { Pager } from "@/components/admin/paging";
import { Card, Pill } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { gapText, thingsOf } from "@/lib/health-text";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";

export const metadata: Metadata = { title: "Things" };

export default function ThingsPage({ searchParams }: PageProps<"/admin/things">) {
  return <AdminPage load={async () => {
    const sp = await searchParams;
    const q = typeof sp.q === "string" ? sp.q.trim() : "";
    // From Health: the things of one category that lack one detail ("whs.year").
    const missing = typeof sp.missing === "string" ? sp.missing : null, dot = missing?.indexOf(".") ?? -1;
    const page = Math.max(0, Math.floor(Number(sp.p)) || 0);
    const type = missing?.slice(0, dot) ?? "", detail = missing?.slice(dot + 1) ?? "";
    const lack = dot > 0 ? await getLacking(type, detail, page) : null;
    const hits = lack ? lack.rows : q.length >= 2 ? await findThings(q) : [];
    // Nothing typed yet: what was changed last is often what somebody comes back for.
    const last = !lack && q.length < 2 ? (await getHistory(null, "things", null, 12)).filter((e) => e.entity) : [];
    return (
      <>
        {lack ? (
          <>
            <Link href="/admin/health" className="mb-2 inline-flex min-h-11 items-center gap-1.5 font-medium text-mut hover:text-ink"><ArrowLeft size={18} aria-hidden />Health</Link>
            <div className="flex items-center gap-3">
              <CategoryTile categoryKey={type} size={48} />
              <div><h1 className="font-display text-[28px] font-semibold leading-none tracking-[-0.03em]">{thingsOf(type)}</h1><p className="mt-1.5 text-mut">{lack.total.toLocaleString("en")} {gapText(detail)[2]}</p></div>
            </div>
          </>
        ) : (
          <>
            <h1 className="mb-5 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Things</h1>
            <QuerySearch label="Find a place, a race track, a film" />
          </>
        )}
        {last.length > 0 ? <><h2 className="mb-2.5 mt-6 heading">Changed last</h2><HistoryRows edits={last} /></> : <Card className="mt-4 overflow-hidden">
          <ul>
            {hits.map((h) => (
              <li key={h.id} className="border-b border-line last:border-b-0">
                <Link href={`/admin/things/${h.id}`} className="flex min-h-16 items-center gap-3 px-4 hover:bg-bg">
                  <CategoryTile categoryKey={h.type} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.name}</span><span className="text-sm text-mut">{category(h.type).label}{h.country ? `, ${h.country}` : ""}</span></span>
                  {h.draft && <Pill tone="amber">Draft</Pill>}
                </Link>
              </li>
            ))}
            {!hits.length && <li className="px-4 py-10 text-center text-mut">{lack ? "Nothing is missing here any more." : q.length >= 2 ? "Nothing found with that name." : "Type a name to edit it."}</li>}
          </ul>
        </Card>}
        {lack && <Pager base="/admin/things" keep={{ missing }} page={page} size={PAGE} total={lack.total} />}
      </>
    );
  }} />;
}
