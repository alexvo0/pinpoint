import { Suspense, type ReactNode } from "react";
import { BackButton } from "@/components/back-button";
import { CategoryTile } from "@/components/icon";
import { LastPage } from "@/components/last-page";
import { LoadingRows } from "@/components/loading";
import { getListTop } from "@/lib/data";

/** While the page of a list loads: that page as it was seen last on this device, or else at least which list it is. */
export async function ListSoon({ slug, part, children }: { slug: string; part?: string; children: ReactNode }) {
  const top = await getListTop(slug, part).catch(() => null);
  if (!top) return children;
  return (
    <Suspense fallback={(
      <LastPage>
        <div className="flex items-start gap-3">
          <BackButton />
          <CategoryTile categoryKey={top.categoryKey} look={top.look} size={44} />
          <p className="min-w-0 flex-1 pt-2.5 font-display text-[22px] font-bold leading-[1.08] tracking-[-0.03em] text-balance [overflow-wrap:anywhere] desk:pt-2 desk:text-[32px]">{top.name}</p>
        </div>
        <LoadingRows rows={8} className="mt-6" />
      </LastPage>
    )}>{children}</Suspense>
  );
}
