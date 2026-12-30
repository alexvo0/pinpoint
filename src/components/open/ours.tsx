import { isClosed } from "@/lib/closed";
import { countWord } from "@/lib/categories";
import type { getList } from "@/lib/data";
import { listHref } from "@/lib/list-parts";
import { sharedRpc } from "@/lib/shared";
import { showsTotal } from "@/lib/total";
import type { OpenInfo } from "@/components/open/open-ticking";
import { trackWord } from "@/components/open/open-view";

/** So many ticks fit in one go (saveOpen). A longer list still asks to sign in first. */
const MOST = 500;

/** What one of our lists, or a part of it, needs to tick without an account. Null: it doesn't. */
export async function oursInfo(list: NonNullable<Awaited<ReturnType<typeof getList>>>): Promise<OpenInfo | null> {
  const { own } = list, total = own?.total ?? list.allTotal, part = own?.part?.can ? own.part.id : null;
  if (list.signedIn || list.failed || list.about.by.kind === "person" || list.left || list.catalogue || !total || total > MOST) return null;
  // A part that nobody can follow by itself saves the whole list, when that is short enough to want.
  if (own && !part && list.allTotal > MOST) return null;
  let only: string[] | null = null, shut: string[] = [];
  if (own || list.shut) {
    const args = { p_list_id: Number(list.id), p_part: list.part?.id ? Number(list.part.id) : list.typeId ? Number(list.typeId) : null, p_filter: "all", p_sort: "az", p_q: null, p_limit: MOST, p_offset: 0, ...(list.fact && (list.part || !list.typeId) && { p_fact: list.fact }) };
    const page = (await sharedRpc("my_list_page", args).catch(() => null)) as { rows: { id: string | number; closed?: string | null; reopens?: string | null }[] } | null;
    if (!page) return null;
    if (own) only = page.rows.map((r) => String(r.id));
    shut = page.rows.filter((r) => isClosed(r.closed, r.reopens)).map((r) => String(r.id));
  }
  return { shut, face: { categoryKey: list.categoryKey, look: list.look }, id: list.id, name: own?.name ?? list.name, path: own ? listHref(list.slug, own.part) : list.path, code: null, total, things: [], done: [], signedIn: false,
    word: countWord(list.categoryKey, list.word), track: trackWord(list.categoryKey, list.word), ours: { part, only, goal: showsTotal({ done: 1, total }, list.rule) } };
}
