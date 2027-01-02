"use client";

import { useRef, useState } from "react";
import { NotePencil, PencilSimple, ShareNetwork } from "@phosphor-icons/react";
import { EditThing } from "@/components/make/edit-thing";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";
import { sharePath } from "@/lib/share";

/** On a computer beside the heart. A phone shares from its browser. */
export const ShareThing = ({ name }: { name: string }) => <button type="button" onClick={() => void sharePath(location.pathname, name)} aria-label={`Share ${name}`} title="Share" className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-[var(--c0)] desk:inline-flex"><ShareNetwork size={21} aria-hidden /></button>;

/** Three dots on a thing. `mine`: you added it and nobody else uses it, so you change it yourself. */
export function ThingMenu({ entityId, name, signedIn, mine, link }: { entityId: string; name: string; signedIn: boolean; mine: boolean; /** As words beside "About", on a computer. */ link?: boolean }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false), show = () => { setOpen(true); panel.current?.showModal(); }, label = mine ? "Edit" : "Suggest an edit";
  return (
    <>
      {link ? <button type="button" onClick={show} className="-my-2.5 min-h-11 text-[15px] font-medium text-acc">{label}</button> : <MoreMenu label={`More about ${name}`} items={[{ label, icon: mine ? <PencilSimple size={20} aria-hidden /> : <NotePencil size={20} aria-hidden />, onSelect: show }]} />}
      {mine ? <EditThing ref={panel} mine id={entityId} name={name} open={open} onClose={close} />
        : <SuggestEdit ref={panel} entityId={entityId} signedIn={signedIn} open={open} onClose={close} />}
    </>
  );
}
