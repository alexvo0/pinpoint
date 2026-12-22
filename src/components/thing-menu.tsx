"use client";

import { useRef, useState } from "react";
import { NotePencil, PencilSimple } from "@phosphor-icons/react";
import { EditThing } from "@/components/make/edit-thing";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";

/** Three dots on a thing. `mine`: you added it and nobody else uses it, so you change it yourself. */
export function ThingMenu({ entityId, name, signedIn, mine }: { entityId: string; name: string; signedIn: boolean; mine: boolean }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <MoreMenu label={`More about ${name}`} items={[{ label: mine ? "Edit" : "Suggest an edit", icon: mine ? <PencilSimple size={20} aria-hidden /> : <NotePencil size={20} aria-hidden />, onSelect: () => { setOpen(true); panel.current?.showModal(); } }]} />
      {mine ? <EditThing ref={panel} mine id={entityId} name={name} open={open} onClose={close} />
        : <SuggestEdit ref={panel} entityId={entityId} signedIn={signedIn} open={open} onClose={close} />}
    </>
  );
}
