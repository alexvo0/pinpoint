import { CategoryTile } from "@/components/icon";
import type { MadeList } from "@/lib/made";
import { listPhoto } from "@/lib/own-lists";

/** The cover of a list with photos, else its icon. */
export const Face = ({ list: l, size }: { list: MadeList; size: number }) => l.cover
  // eslint-disable-next-line @next/next/no-img-element
  ? <img src={listPhoto(l.cover, true)} alt="" className="shrink-0 rounded-[14px] object-cover" style={{ width: size, height: size }} /> : <CategoryTile categoryKey={l.category} look={l} size={size} />;
export const TODO = "inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--todo)] px-2.5 text-[13px] font-semibold text-[var(--todo-ink)]";
