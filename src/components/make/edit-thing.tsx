"use client";

import { useEffect, useState, useTransition, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { X } from "@phosphor-icons/react";
import { loadDetails } from "@/app/suggest-actions";
import { saveOwnThing } from "@/app/own-list-actions";
import { CountryPick } from "@/components/country-pick";
import { Field, inputClass } from "@/components/admin/ui";
import { showToast } from "@/components/toast";

type Props = { ref: RefObject<HTMLDialogElement | null>; id: string; name: string; open: boolean; onClose: () => void };

/** The name and country of something you added yourself, while nobody else uses it. */
export function EditThing({ ref, id, name, open, onClose }: Props) {
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={`edit-${id}`} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      className="mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-sheet bg-card text-left text-ink backdrop:bg-black/30 desk:mb-auto desk:max-w-md desk:rounded-map">
      {open && <Form id={id} name={name} close={() => ref.current?.close()} />}
    </dialog>
  );
}

function Form({ id, name, close }: { id: string; name: string; close: () => void }) {
  const router = useRouter();
  const [v, setV] = useState(name);
  const [at, setAt] = useState<{ all: { key: string; name: string }[]; codes: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    let live = true;
    loadDetails(id).then((d) => { if (live && d) setAt({ all: d.countries, codes: d.codes }); }, () => { if (live) setError("No connection. Try again."); });
    return () => { live = false; };
  }, [id]);
  return (
    <form className="grid gap-4 px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-4" onSubmit={(e) => {
      e.preventDefault();
      if (!at) return;
      start(async () => {
        const r = await saveOwnThing(id, { name: v, countries: at.codes }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
        if (!r.ok) return setError(r.error);
        close(); showToast({ title: "Saved" }); router.refresh();
      });
    }}>
      <div className="flex items-center gap-1">
        <h2 id={`edit-${id}`} className="flex-1 font-display text-2xl font-semibold tracking-[-0.03em]">Edit</h2>
        <button type="button" aria-label="Close" onClick={close} className="-mr-3 inline-flex size-11 items-center justify-center text-mut"><X size={20} aria-hidden /></button>
      </div>
      <Field label="Name"><input required maxLength={200} value={v} onChange={(e) => setV(e.target.value)} className={inputClass} /></Field>
      {at ? <CountryPick label="Country" countries={at.all} value={at.codes} onChange={(codes) => setAt({ ...at, codes })} /> : !error && <p className="text-sm text-mut" role="status">Loading the countries</p>}
      {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
      <button type="submit" disabled={pending || !at || !v.trim()} className="btn disabled:opacity-50">{pending ? "Saving" : "Save"}</button>
    </form>
  );
}
