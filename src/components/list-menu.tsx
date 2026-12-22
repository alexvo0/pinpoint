"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { NotePencil, PencilSimple, SealCheck } from "@phosphor-icons/react";
import { ListAbout, type About } from "@/components/list-about";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";
import type { Mark } from "@/lib/list-mark";

/** The three dots on a list. The maker edits where others suggest an edit. */
export function ListMenu({ listId, mark, about, mine, signedIn }: { listId: string; mark: Mark | null; about: About; mine: boolean; signedIn: boolean }) {
  const router = useRouter();
  const who = useRef<HTMLDialogElement>(null);
  const suggest = useRef<HTMLDialogElement>(null);
  return (
    <>
      <MoreMenu label="More about this list" items={[
        { label: "Who is behind this list?", icon: <SealCheck size={21} />, onSelect: () => who.current?.showModal() },
        mine ? { label: "Edit list", icon: <PencilSimple size={21} />, onSelect: () => router.push(`/make/${listId}`) }
          : { label: "Suggest an edit", icon: <NotePencil size={21} />, onSelect: () => suggest.current?.showModal() },
      ]} />
      <ListAbout ref={who} mark={mark} about={about} />
      {!mine && <SuggestEdit ref={suggest} listId={listId} signedIn={signedIn} />}
    </>
  );
}
