"use client";

import { useEffect, useState } from "react";
import { Check, X } from "@phosphor-icons/react";
import { listAddress } from "@/app/own-list-actions";
import { useChange, Wrong } from "@/components/make/edit-list";
import { Sheet } from "@/components/profile/sheet";

/** The address of a list: made from its name until its maker chooses one. It says at once whether it is free. */
export function AddressSheet({ listId, start, now, onClose }: { listId: string; /** "pinpoint.app/lotte/l/" */ start: string; now: string; onClose: () => void }) {
  const { error, pending, run } = useChange();
  const [text, setText] = useState(now), [seen, setSeen] = useState<{ for: string; address: string; free: boolean } | null>(null);
  useEffect(() => {
    if (text === now) return;
    let old = false;
    const t = setTimeout(async () => {
      const r = await listAddress(listId, text, false).catch(() => null);
      if (!old && r?.ok) setSeen({ for: text, ...r.data });
    }, 300);
    return () => { old = true; clearTimeout(t); };
  }, [listId, now, text]);
  const said = text !== now && seen?.for === text ? seen : null;
  return (
    <Sheet title="Address" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => listAddress(listId, text, true), "Saved. Old links keep working", onClose); }}>
        <label className="block"><span className="mb-2 block px-1 text-mut [overflow-wrap:anywhere]">{start}</span>
          <input autoFocus value={text} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setText(e.target.value.toLowerCase().replace(/\s+/g, "-"))} aria-describedby="address-says"
            className="min-h-12 w-full rounded-tabs border border-cl bg-card px-3.5 text-base font-medium" /></label>
        <p id="address-says" role="status" className="mt-2 flex min-h-5 items-center gap-1.5 px-1 text-sm text-mut">
          {said && (said.free ? <><Check size={15} weight="bold" className="shrink-0 text-tk" aria-hidden /><span className="[overflow-wrap:anywhere]">{said.address === text ? "Free." : `Becomes ${said.address}.`} Old links keep working.</span></>
            : <><X size={15} weight="bold" className="shrink-0 text-bad" aria-hidden />Another list of yours has or had this one</>)}
        </p>
        <Wrong text={error} />
        <button type="submit" disabled={pending || !said?.free} className="btn mt-3 w-full disabled:opacity-50">Save</button>
      </form>
    </Sheet>
  );
}
