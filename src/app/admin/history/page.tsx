import type { Metadata } from "next";
import Link from "next/link";
import { getHistory } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { HistoryRows } from "@/components/admin/history-rows";
import { Chips } from "@/components/admin/paging";
import { QuerySearch } from "@/components/admin/query-search";
import { secondary } from "@/components/admin/ui";

export const metadata: Metadata = { title: "History" };

const ABOUT = [["all", "All"], ["lists", "Lists"], ["things", "Things"], ["categories", "Categories"]] as const;

export default function HistoryPage({ searchParams }: PageProps<"/admin/history">) {
  return <AdminPage load={async () => {
    const sp = await searchParams, one = (k: string) => (typeof sp[k] === "string" ? sp[k] : "");
    const before = /^\d{1,18}$/.test(one("before")) ? one("before") : null, q = one("q").trim().slice(0, 80);
    const about = ABOUT.some(([k]) => k === one("about")) ? one("about") : "all";
    const edits = await getHistory(before, about === "all" ? null : about, q || null);
    const older = new URLSearchParams({ ...(q && { q }), ...(about !== "all" && { about }), before: edits.at(-1)?.id ?? "" });
    return (
      <>
        <h1 className="mb-5 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">History</h1>
        <QuerySearch label="Find an edit" />
        <Chips base="/admin/history" keep={{ q }} name="about" items={ABOUT} on={about} />
        <HistoryRows edits={edits} none={q || about !== "all" ? "Nothing found" : undefined} />
        {edits.length === 50 && <Link href={`/admin/history?${older}`} className={`${secondary} mt-4`}>Older</Link>}
      </>
    );
  }} />;
}
