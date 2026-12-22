"use client";

import { useRef } from "react";
import { NotePencil } from "@phosphor-icons/react";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";

/** Three dots on a thing. */
export function ThingMenu({ entityId, name, signedIn }: { entityId: string; name: string; signedIn: boolean }) {
  const suggest = useRef<HTMLDialogElement>(null);
  return (
    <>
      <MoreMenu label={`More about ${name}`} items={[{ label: "Suggest an edit", icon: <NotePencil size={20} aria-hidden />, onSelect: () => suggest.current?.showModal() }]} />
      <SuggestEdit ref={suggest} entityId={entityId} signedIn={signedIn} />
    </>
  );
}
