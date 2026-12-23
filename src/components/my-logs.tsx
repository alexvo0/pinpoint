"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CaretDown, Plus, Star } from "@phosphor-icons/react";
import type { Progress } from "@/app/actions";
import { AddYear } from "@/components/add-year";
import { sayMoved } from "@/components/log-button";
import { LogForm } from "@/components/log-form";
import { showToast } from "@/components/toast";
import type { EntityLog, FieldDef } from "@/lib/data";

type Props = {
  entityId: string; fields: FieldDef[]; statusLabels: Record<string, string>; repeatable: boolean; logs: EntityLog[];
  venues: { name: string; city?: string; wikidata?: string }[]; generations: { from: number; name?: string }[]; versions: string[]; currency: string;
};
/** What makes sense before you went. */
const WISH = new Set(["note", "companions", "visibility"]);
const CARD = "rounded-card border border-cl bg-card";

/**
 * On the page of a thing, once it is logged: the details, to fill in right there. One log stands open; several visits are
 * rows that fold open. `?log=1` (the (i) on a list) goes to your latest log, `?log=<id>` to that one. Without a log yet,
 * `?log=1` shows an empty form: nothing is logged until it is saved.
 */
export function MyLogs({ entityId, fields, statusLabels, repeatable, logs, venues, generations, versions, currency }: Props) {
  const q = useSearchParams().get("log");
  const router = useRouter(), path = usePathname();
  const box = useRef<HTMLElement>(null);
  const visits = logs.filter((l) => l.status === "logged"), wish = logs.find((l) => l.status === "wishlisted");
  const latest = [...visits].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const asked = q === "1" ? latest?.id ?? "new" : q && visits.some((l) => l.id === q) ? q : null;
  const [open, setOpen] = useState<string | null>(asked);
  const [seen, setSeen] = useState(q);
  if (q !== seen) { setSeen(q); if (asked) setOpen(asked); }
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: "center" }); }, [asked]);

  const clean = () => { if (q) router.replace(path, { scroll: false }); };
  const form = { entityId, venues, generations, versions, currency, standing: true };
  const added = (_: boolean, moved: Progress[]) => { setOpen(null); clean(); sayMoved("Logged", moved); };
  const saved = (removed: boolean) => { if (removed) setOpen(null); clean(); showToast({ title: removed ? "Log removed" : "Saved" }); };
  const title = (t: string) => <h2 className="mb-2 text-sm font-medium text-mut">{t}</h2>;

  if (!visits.length) {
    if (open === "new") {
      return <section ref={box} className="mt-6">{title("Your log")}<div className={`${CARD} p-4`}><LogForm {...form} fields={fields} edit={wish && { ...wish, status: "logged" }} standing={false} keep onSaved={added} /></div></section>;
    }
    if (!wish) return null;
    return (
      <section ref={box} className="mt-6">
        {title(statusLabels.wishlisted ?? "For later")}
        <div className={`${CARD} p-4`}><LogForm key={wish.id} {...form} fields={fields.filter((f) => WISH.has(f.key))} edit={wish} keep onSaved={saved} /></div>
      </section>
    );
  }
  const fold = (id: string) => { setOpen(open === id ? null : id); clean(); };
  return (
    <section ref={box} className="mt-6">
      {title(visits.length > 1 ? "Your logs" : "Your log")}
      <div className={`overflow-hidden ${CARD}`}>
        {/* The button at the top takes a single log off. */}
        {visits.length === 1 && <div className="p-4"><LogForm key={latest.id} {...form} fields={fields} edit={latest} keep onSaved={saved} /></div>}
        {visits.length > 1 && visits.map((l) => (
          <div key={l.id} className="border-b border-line last:border-b-0">
            <div className="flex min-h-14 items-center gap-2 pr-4">
              <button type="button" aria-expanded={open === l.id} onClick={() => fold(l.id)} className="flex min-h-14 flex-1 items-center gap-2 pl-4 text-left">
                <CaretDown size={14} weight="bold" className={`text-mut transition-transform ${open === l.id ? "rotate-180" : ""}`} aria-hidden />
                <span className="flex-1">{statusLabels.logged ?? "Logged"}</span>
                <span className="flex items-center gap-2 text-sm tabular-nums text-mut">
                  {l.rating ? <span className="inline-flex items-center gap-1"><Star size={14} weight="fill" className="text-acc" aria-hidden />{l.rating / 2}</span> : null}
                  {l.year}
                </span>
              </button>
              {!l.year && open !== l.id && <AddYear logId={l.id} />}
            </div>
            {open === l.id && <div className="px-4 pb-4"><LogForm {...form} fields={fields} edit={l} onSaved={saved} /></div>}
          </div>
        ))}
        {repeatable && (
          <div className="border-t border-line">
            <button type="button" aria-expanded={open === "new"} onClick={() => fold("new")} className="flex min-h-14 w-full items-center gap-2 px-4 font-medium text-acc">
              <Plus size={16} weight="bold" aria-hidden />Log another visit
            </button>
            {open === "new" && <div className="px-4 pb-4"><LogForm {...form} fields={fields} another onSaved={added} /></div>}
          </div>
        )}
      </div>
    </section>
  );
}
