import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import { getDraft, getDraftPoints, getDraftThings } from "@/lib/admin";
import { pointsMap, project } from "@/lib/geo";
import { AdminPage } from "@/components/admin/wait";
import { Card } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { StillMap } from "@/components/list-map";

export const metadata: Metadata = { title: "As people will see it" };

/** A list that waits, drawn like the page of a list: its map and the best known things on it. Nothing here can be ticked. */
export default function PreviewPage({ params }: PageProps<"/admin/drafts/[id]/preview">) {
  return <AdminPage load={async () => {
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id)) notFound();
    const [draft, points, rows] = await Promise.all([getDraft(id), getDraftPoints(id), getDraftThings(id, "rest", 60)]);
    if (!draft) notFound();
    const map = pointsMap(points.map(([lat, lng, n]) => { const [x, y] = project(lng, lat); return [x, y, 0, n]; }), 2);
    const look = { icon: draft.new_category?.icon ?? null, hue: draft.new_category?.hue ?? null };
    const shown = rows.rows.filter((t) => t.state === "on").slice(0, 40);
    return (
      <div className="mx-auto max-w-[720px]">
        <Link href={`/admin/drafts/${id}`} className="-ml-1 inline-flex min-h-11 items-center gap-1 text-mut hover:text-ink"><CaretLeft size={17} aria-hidden />Back to your choices</Link>
        <div className="mb-4 flex items-center gap-3">
          <CategoryTile categoryKey={draft.category} look={look} size={48} />
          <div><h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">{draft.name}</h1>
            <p className="mt-1 text-sm text-mut">0 of {draft.on.toLocaleString("en")} {draft.new_category?.counted ?? "visited"}. Only you see this.</p></div>
        </div>
        {map && <Card className="mb-4 aspect-[2] overflow-hidden"><StillMap map={map} label={draft.name} /></Card>}
        <Card className="overflow-hidden">
          <ul>{shown.map((t) => (
            <li key={t.id} className="flex min-h-16 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
              <span aria-hidden className="size-6 shrink-0 rounded-lg border-2 border-ring" />
              <span className="min-w-0"><span className="block font-medium">{t.name}</span><span className="block text-sm text-mut">{t.place}{t.closed && ", closed"}</span></span>
            </li>
          ))}</ul>
          {draft.on > shown.length && <p className="px-4 py-4 text-mut">And {(draft.on - shown.length).toLocaleString("en")} more</p>}
        </Card>
      </div>
    );
  }} />;
}
