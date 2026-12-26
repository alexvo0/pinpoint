"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Check, NotePencil } from "@phosphor-icons/react";
import { removeLog, saveLog, type SaveResult } from "@/app/actions";
import { askedNow, FIELD_ICON, isFilled, LogField, toInput, valuesOf, type LogValues } from "@/components/log-fields";
import type { EntityLog, FieldDef } from "@/lib/data";
import type { LogInput } from "@/lib/log-input";
import type { Progress } from "@/lib/moved";
import { keepAndSend } from "@/lib/waiting";

type Props = {
  entityId: string; name: string; fields: FieldDef[];
  /** What people pay with there. */ currency: string;
  /** The log being edited, or none for a new one. */
  edit?: EntityLog | null;
  /** A new visit beside the ones there are, instead of the details of a bare tick. */ another?: boolean;
  /** On the page of a thing: shows everything that is filled in, and the save button only once something changed. */
  standing?: boolean;
  /** Removing is offered elsewhere. */ keep?: boolean;
  /** Something is filled in that isn't saved yet, or no longer. */ onChanged?: (changed: boolean) => void;
  onSaved: (removed: boolean, moved: Progress[]) => void; /** It finished a list, which opens now. */ onLeave?: () => void;
  /** Beside a list you make or change: a wide Save, no date filled in, and a finished list doesn't open. `more` stands above Save. */
  beside?: { more?: (submit: () => void) => ReactNode };
  /** The list isn't there yet, so its logs wait: this gets them instead of the server. */ hold?: { save: (input: LogInput) => void; remove: () => void };
};

/** The questions of a log, with its save button. It is ticked already, so it never asks been or want to go. */
export function LogForm({ entityId, name, fields, currency, edit, another = false, standing = false, keep = false, onChanged, onSaved, onLeave, beside, hold }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A new log starts at this year; an edited one keeps its own date, or none.
  const [was, setWas] = useState(() => valuesOf(edit, fields, currency, beside ? "" : new Date().getFullYear()));
  const [v, setV] = useState(was);
  const changed = !edit || JSON.stringify(v) !== JSON.stringify(was);
  useEffect(() => { onChanged?.(changed); }, [changed, onChanged]);
  const set = <K extends keyof LogValues>(k: K, val: LogValues[K]) => { if (k === "price") setError(null); setV((o) => ({ ...o, [k]: val })); };

  const filled = (k: string) => isFilled(v, k);
  const shown = askedNow(fields, v).filter((f) => f.key !== "photos" && f.key !== "status"); // photos have a row of their own on the page
  const [open, setOpen] = useState<Set<string>>(() => new Set(standing ? shown.map((f) => f.key).filter(filled) : []));
  // A car or plane without known generations or versions keeps that question behind its button.
  const upFront = (f: FieldDef) => open.has(f.key) || (f.placement === "first" && !((f.key === "generation" || f.key === "version") && !f.choices.length));
  const first = shown.filter(upFront), later = shown.filter((f) => !upFront(f));

  function submit() {
    setError(null);
    const input = toInput(entityId, v);
    if (!input) { setError("That price is not a number."); return; }
    Object.assign(input, { logId: edit?.id, another });
    if (hold) { hold.save(input); setWas(v); onSaved(false, []); return; }
    start(async () => {
      // A new log is kept on this device until it arrived. A change to one that is there already needs a connection.
      const res = edit
        ? await saveLog(input).catch((e: unknown): SaveResult => {
          unstable_rethrow(e); // Signed out: on to the sign-in page.
          return { ok: false, error: "Could not save. Check your connection and try again." };
        })
        : await keepAndSend({ entity: entityId, name, log: input }, (key) => saveLog(input, key));
      if (res === "waiting") { setWas(v); onSaved(false, []); return; }
      if (!res.ok) { setError(res.error ?? "Could not save."); return; }
      setWas(v);
      // Finishing a list you follow opens it, with its badge and this row lit; no message.
      if (res.finished && !beside) { onLeave?.(); router.push(`/l/${res.finished}?finished=1&lit=${entityId}`); return; }
      onSaved(false, res.moved ?? []);
    });
  }

  const [sure, setSure] = useState(false);
  function remove() {
    if (hold) { hold.remove(); onSaved(true, []); return; }
    if (!edit) return;
    start(async () => {
      const res = await removeLog(edit.id).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
      if (!res.ok) { setError("Could not remove it."); return; }
      onSaved(true, []);
    });
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        {first.map((f) => <LogField key={f.key} f={f} v={v} set={set} entityId={entityId} start={open.has(f.key)} />)}
      </div>
      {(later.length > 0 || !standing || changed) && <div className="mt-3.5 flex min-h-12 items-center gap-2">
        <div className="flex flex-1 flex-wrap gap-2">
          {later.map((f) => {
            const I = FIELD_ICON[f.key] ?? NotePencil;
            return (
              <button key={f.key} type="button" aria-label={f.label} title={f.label}
                onClick={() => setOpen(new Set(open).add(f.key))}
                className={`inline-flex size-11 items-center justify-center rounded-full border ${filled(f.key) ? "border-acc bg-tint text-tk" : "border-cl text-mut"}`}>
                <I size={20} />
              </button>
            );
          })}
        </div>
        {!beside && (!standing || changed) && (
          <button type="button" onClick={submit} disabled={pending} aria-label="Save"
            className="btn inline-flex size-12 shrink-0 items-center justify-center rounded-full disabled:opacity-60">
            <Check size={22} weight="bold" />
          </button>
        )}
      </div>}
      {beside && (
        <div className="mt-3 grid gap-3">{beside.more?.(submit)}
          <button type="button" onClick={submit} disabled={pending || !changed} className="btn w-full disabled:opacity-60">{pending ? "Saving" : "Save"}</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--motor-deep)]">{error}</p>}
      {edit && !keep && (
        <div className="mt-3 border-t border-line pt-1.5">
          {sure ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm text-mut">Remove this log and its photos?</span>
              <button type="button" onClick={() => setSure(false)} className="min-h-11 rounded-full px-4 text-sm font-medium text-mut">Keep</button>
              <button type="button" disabled={pending} onClick={remove}
                className="min-h-11 rounded-full bg-[var(--motor-deep)] px-4 text-sm font-semibold text-card disabled:opacity-60">Remove</button>
            </div>
          ) : (
            <button type="button" onClick={() => setSure(true)} className="min-h-11 text-sm font-medium text-[var(--motor-deep)]">Remove this log</button>
          )}
        </div>
      )}
    </>
  );
}
