"use client";

import Link from "next/link";
import { ArrowCounterClockwise } from "@phosphor-icons/react";
import { undoEdit } from "@/app/admin/actions";
import type { Edit } from "@/lib/admin-types";
import { settingNames } from "@/lib/admin-lists";
import { useAct } from "@/components/admin/shell";
import { When } from "@/components/admin/when";
import { Card } from "@/components/admin/ui";

const ACTION: Record<string, string> = {
  edit_entity: "Edited", edit_photo: "Photo", edit_list: "Edited", merge: "Merged", keep_both: "Kept apart", remove_thing: "Removed", new_list: "New list", list_add: "Added", list_remove: "Taken off",
  list_order: "Order", list_note: "Line", take_down: "Taken out of sight", live: "Put live", offline: "Taken offline", approve: "Approved", decline: "Not approved",
  popular: "Order",
  start_lists: "Order",
  search: "Search",
  missing_yes: "Missing thing added", missing_no: "Missing thing left off", missing_moved: "Put on another list",
  org_approve: "Gold mark given", org_unapprove: "Gold mark taken away", delete_draft: "Draft deleted",
  draft_live: "Put live", draft_update: "Updated",
  add_choice: "New answer", decline_answer: "Answer not used", same_choice: "Same answer", remove_choice: "Answer taken off",
  edit_category: "Category", new_category: "New category", merge_category: "Category",
};

export function HistoryRows({ edits, none = "Nothing changed yet" }: { edits: Edit[]; none?: string }) {
  const { act, pending } = useAct();
  return (
    <Card className="overflow-hidden">
      <ul>
        {edits.map((h) => {
          const href = h.list ? `/admin/lists/${h.list}` : h.entity ? `/admin/things/${h.entity}` : null;
          return (
            <li key={h.id} className="flex min-h-16 items-center gap-3 border-b border-line py-2 pl-4 pr-2 last:border-b-0">
              <span className={`min-w-0 flex-1 ${h.undone ? "text-mut line-through" : ""}`}>
                <span className="block font-medium">{ACTION[h.action] ?? h.action}: {href ? <Link href={href} className="hover:underline">{h.title}</Link> : h.title}</span>
                {h.detail && <span className="block text-sm text-mut">{h.action === "edit_list" ? settingNames(h.detail) : h.detail}</span>}
              </span>
              <span className="text-right text-sm text-mut"><When at={h.at} /></span>
              {h.draft && !h.undone ? <Link href={`/admin/drafts/${h.draft}`} aria-label={`Undo: ${h.title}`} title="Undo" className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb"><ArrowCounterClockwise size={20} /></Link>
              : h.undone || h.action === "delete_draft" ? <span className="w-14 text-center text-sm text-mut">{h.undone ? "Undone" : ""}</span> : (
                <button type="button" disabled={pending} aria-label={`Undo: ${h.title}`} title="Undo" className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb"
                  onClick={() => act(() => undoEdit(h.id), "Undone", { noUndo: true })}><ArrowCounterClockwise size={20} /></button>
              )}
            </li>
          );
        })}
        {!edits.length && <li className="px-4 py-10 text-center text-mut">{none}</li>}
      </ul>
    </Card>
  );
}
