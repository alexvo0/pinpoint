"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ArrowsMerge, CaretLeft, Check, MapPin, Minus, NotePencil, PencilSimple, Plus, Question, SquaresFour, X } from "@phosphor-icons/react";
import { suggestEdit } from "@/app/suggest-actions";

type Choice = { kind: string; label: string; Icon: typeof Plus; ask: string; more: string };
const THING: Choice[] = [
  { kind: "name", label: "The name", Icon: PencilSimple, ask: "What should it be called?", more: "How do you know? A link helps" },
  { kind: "place", label: "The place on the map", Icon: MapPin, ask: "Where is it? An address or coordinates", more: "How do you know? A link helps" },
  { kind: "fact", label: "A fact", Icon: NotePencil, ask: "What should it say?", more: "How do you know? A link helps" },
  { kind: "double", label: "It is on here twice", Icon: ArrowsMerge, ask: "What is the other one called?", more: "Anything else?" },
  { kind: "other", label: "Something else", Icon: Question, ask: "What should change?", more: "Anything else?" },
];
const LIST: Choice[] = [
  { kind: "missing", label: "Something is missing", Icon: Plus, ask: "What is missing?", more: "Why does it belong? A link helps" },
  { kind: "not_here", label: "Something does not belong", Icon: Minus, ask: "Which one?", more: "Why not?" },
  { kind: "category", label: "The category", Icon: SquaresFour, ask: "Which category fits better?", more: "Why?" },
  { kind: "text", label: "The name or text", Icon: PencilSimple, ask: "What should it say?", more: "Anything else?" },
  { kind: "other", label: "Something else", Icon: Question, ask: "What should change?", more: "Anything else?" },
];

/** "Suggest an edit" for a thing or a list, opened from the menu behind the three dots. */
export function SuggestEdit({ ref, entityId, listId, signedIn }: { ref: React.RefObject<HTMLDialogElement | null>; entityId?: string; listId?: string; signedIn: boolean }) {
  const path = usePathname();
  // A new sheet every time it closes, so it starts empty again.
  const [round, setRound] = useState(0);
  return (
    <dialog ref={ref} onClose={() => setRound((n) => n + 1)} aria-labelledby="suggest-title"
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      className="mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-sheet bg-card text-left text-ink backdrop:bg-black/30 desk:mb-auto desk:max-w-md desk:rounded-map">
      <Sheet key={round} choices={listId ? LIST : THING} entityId={entityId} listId={listId} signedIn={signedIn} path={path} close={() => ref.current?.close()} />
    </dialog>
  );
}

function Sheet({ choices, entityId, listId, signedIn, path, close }: {
  choices: Choice[]; entityId?: string; listId?: string; signedIn: boolean; path: string; close: () => void;
}) {
  const [pick, setPick] = useState<Choice | null>(null);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 py-2.5 text-base";
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut";
  const body = "grid gap-3 px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-4";

  if (sent) {
    return (
      <div className={`${body} justify-items-center text-center`} role="status">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-tint text-tk"><Check size={24} weight="bold" aria-hidden /></span>
        <h2 id="suggest-title" className="font-display text-2xl font-semibold tracking-[-0.03em]">Thank you</h2>
        <p className="text-mut">See what happens with it under <Link href="/suggestions" className="underline">your suggestions</Link>.</p>
        <button type="button" onClick={close} className="min-h-11 rounded-2xl bg-segb px-6 font-medium">Close</button>
      </div>
    );
  }
  return (
    <div className={body}>
      <div className="flex items-center gap-1">
        {pick && <button type="button" aria-label="Back" onClick={() => { setPick(null); setError(null); }} className={`${icon} -ml-3`}><CaretLeft size={20} /></button>}
        <h2 id="suggest-title" className="flex-1 font-display text-2xl font-semibold tracking-[-0.03em]">{pick?.label ?? "What should change?"}</h2>
        <button type="button" aria-label="Close" onClick={close} className={`${icon} -mr-3`}><X size={20} /></button>
      </div>
      {!signedIn ? (
        <>
          <p className="text-mut">Sign in to suggest an edit, so you can see what happens with it.</p>
          <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn inline-flex items-center justify-center">Sign in</Link>
        </>
      ) : !pick ? choices.map((c) => (
        <button key={c.kind} type="button" onClick={() => setPick(c)} className="flex min-h-[52px] items-center gap-3 rounded-tabs bg-bg px-4 text-left font-medium">
          <c.Icon size={20} aria-hidden />{c.label}
        </button>
      )) : (
        <form className="grid gap-4" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await suggestEdit({ kind: pick.kind, entityId, listId, value, note }).catch(() => ({ ok: false, error: "No connection. Try again." }));
            if (r.ok) setSent(true); else setError(r.error ?? "That did not work.");
          });
        }}>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{pick.ask}</span>
            <textarea autoFocus required rows={2} maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} className={input} /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{pick.more}</span>
            <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label>
          {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
          <button type="submit" disabled={pending || !value.trim()} className="btn disabled:opacity-50">{pending ? "Sending" : "Send"}</button>
        </form>
      )}
    </div>
  );
}
