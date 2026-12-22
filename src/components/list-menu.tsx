"use client";

import { useRef } from "react";
import { NotePencil } from "@phosphor-icons/react";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";

/** Three dots on a list you did not make. */
export function ListMenu({ listId, name, signedIn }: { listId: string; name: string; signedIn: boolean }) {
  const suggest = useRef<HTMLDialogElement>(null);
  return (
    <>
      <MoreMenu label={`More about ${name}`} items={[{ label: "Suggest an edit", icon: <NotePencil size={20} aria-hidden />, onSelect: () => suggest.current?.showModal() }]} />
      <SuggestEdit ref={suggest} listId={listId} signedIn={signedIn} />
    </>
  );
}
