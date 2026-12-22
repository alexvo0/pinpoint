import type { Metadata } from "next";
import Link from "next/link";
import { getHistory } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { HistoryRows } from "@/components/admin/history-rows";
import { secondary } from "@/components/admin/ui";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage({ searchParams }: PageProps<"/admin/history">) {
  return <AdminPage load={async () => {
    const { before } = await searchParams;
    const edits = await getHistory(typeof before === "string" && /^\d{1,18}$/.test(before) ? before : null);
    return (
      <>
        <h1 className="mb-5 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">History</h1>
        <HistoryRows edits={edits} />
        {edits.length === 50 && <Link href={`/admin/history?before=${edits[49].id}`} className={`${secondary} mt-4`}>Older</Link>}
      </>
    );
  }} />;
}
