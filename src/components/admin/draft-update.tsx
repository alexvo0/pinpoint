"use client";

import { useRef, useState } from "react";
import { ArrowRight, Eye } from "@phosphor-icons/react";
import Link from "next/link";
import { answerDraft, draftThings } from "@/app/admin/draft-actions";
import type { Draft, DraftResult, DraftShow, DraftThing } from "@/lib/admin-types";
import { closedText } from "@/lib/closed";
import { detailLabel, factText, placeText, type FieldValue } from "@/lib/facts";
import { Answers, Bar, button, Line, LookUp, Name, num, Part, Progress, Small, useSteps } from "@/components/admin/draft-parts";
import { RemoveDraft, RemovedBar } from "@/components/admin/remove-draft";
import { BackToReview, DraftHead } from "@/components/admin/draft-head";
import { Pill } from "@/components/admin/ui";

type Answer = "on" | "off" | "closed";
type Kind = "new" | "changed" | "gone" | "aside";
const ITEMS: Record<Kind, readonly (readonly [Answer, string])[]> = {
  new: [["on", "Add"], ["off", "Skip"]],
  changed: [["on", "Use the new"], ["off", "Keep ours"]],
  gone: [["on", "Keep"], ["closed", "Mark closed"], ["off", "Take off"]],
  aside: [["on", "Only when added"], ["off", "Keep on the list"]],
};

/** What a source says differently about a list that is live already. Every row has an answer from the start. */
export function DraftUpdate({ first, added, changed, gone, aside }: { first: Draft; added: DraftShow; changed: DraftShow; gone: DraftShow; aside: DraftShow }) {
  const { going, start, again } = useSteps(first);
  const [error, setError] = useState<string | null>(null);
  const saved = first.status === "live", away = first.status === "removed";
  const total = first.changes.new + first.changes.changed + first.changes.gone + first.changes.aside;
  const go = async (yes: boolean) => setError(await start(yes));
  return (
    <div className="pb-24 desk:pb-0">
      <BackToReview />
      <DraftHead icon={null} hue={null} type={first.category} name={first.name} line="Update to a live list, from " source={first.source} at={first.prepared}>
        {first.slug && <Link href={`/l/${first.slug}`} className={button.secondary}><Eye size={20} aria-hidden />Open the list</Link>}
      </DraftHead>
      <p className="mt-3 text-mut">Only what differs is here. Everything else stays as it is.</p>
      <fieldset disabled={!!going || saved || away} className="min-w-0">
        <Rows draft={first} kind="new" title="New" first={added} tell={setError} />
        <Rows draft={first} kind="changed" title="Changed" first={changed} tell={setError} />
        <Rows draft={first} kind="gone" title="No longer in the source" note={first.leaves ? "They go off the list unless you keep them" : "They stay on the list unless you take them off"} first={gone} tell={setError} />
        <Rows draft={first} kind="aside" title="No home of this sport" note="Off the list. Who saw it there can still add it, and who logged it keeps it" first={aside} tell={setError} />
      </fieldset>
      <Bar>
        {error && <p role="alert" className="mb-2 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        {going ? <Progress going={going} back={saved || first.status === "leaving"} again={again} /> : away ? <RemovedBar draft={first} /> : (
          <div className="flex items-center justify-between gap-4">
            <div><p className="font-semibold">{saved && first.fixed ? "Saved" : `${num(total)} ${total === 1 ? "change" : "changes"}${saved ? " saved" : ", all filled in"}`}</p>
              <p className="text-sm text-mut">{saved ? (first.fixed ? "Live for more than a week" : "You can undo all of it here") : "Nothing changes until you save"}</p></div>
            {saved ? !first.fixed && <button type="button" onClick={() => go(false)} className={button.secondary}>Undo</button>
              : <span className="flex shrink-0 gap-2"><RemoveDraft draft={first} /><button type="button" onClick={() => go(true)} className={button.primary}>Save</button></span>}
          </div>
        )}
      </Bar>
    </div>
  );
}

function Rows({ draft, kind, title, note, first, tell }: { draft: Draft; kind: Kind; title: string; note?: string; first: DraftShow; tell: (error: string | null) => void }) {
  const [list, setList] = useState(first);
  const [mine, setMine] = useState<Record<string, Answer>>({});
  const nr = useRef<Record<string, number>>({});
  if (!first.total) return null;
  const answer = async (t: DraftThing, a: Answer) => {
    const was = mine[t.id], n = (nr.current[t.id] = (nr.current[t.id] ?? 0) + 1);
    setMine((m) => ({ ...m, [t.id]: a }));
    const r = await answerDraft(draft.id, t.id, a).catch((): DraftResult => ({ ok: false, error: "No connection. Try again." }));
    tell(r.ok ? null : r.error);
    if (!r.ok && n === nr.current[t.id]) setMine((m) => { const rest = { ...m }; if (was) rest[t.id] = was; else delete rest[t.id]; return rest; });
  };
  const more = async () => {
    const r = await draftThings(draft.id, kind, "", list.rows.length).catch(() => null);
    if (r) setList((l) => ({ total: r.total, rows: [...l.rows, ...r.rows.filter((x) => !l.rows.some((y) => y.id === x.id))] }));
    else tell("It did not load. Try again.");
  };
  return (
    <Part title={title} note={note}>
      {list.rows.map((t) => (
        <Line key={t.id} side={<Answers label={t.name} items={ITEMS[kind]} on={mine[t.id] ?? t.answer ?? "on"} pick={(a) => answer(t, a)} />}>
          <span className="flex items-center gap-1"><Name>{kind === "changed" && typeof t.fields.name?.was === "string" ? t.fields.name.was : t.name}</Name><LookUp qid={t.qid} name={t.name} /></span>
          {kind === "changed" ? <Fields t={t} type={draft.category} /> : (
            <Small>{[t.place, t.what, t.closed ? "Closed" : "", kind === "gone" ? people(t.logs ?? 0) : ""].filter(Boolean).join(". ")}</Small>
          )}
          {t.own && <Pill tone="amber">You changed this yourself</Pill>}
        </Line>
      ))}
      {list.total > list.rows.length && <button type="button" onClick={more} className="min-h-12 w-full px-4 text-left font-medium text-tk">Show {Math.min(20, list.total - list.rows.length)} more of {num(list.total)}</button>}
    </Part>
  );
}
const people = (n: number) => (n ? `${num(n)} ${n === 1 ? "person" : "people"} logged it` : "Nobody logged it");

function Fields({ t, type }: { t: DraftThing; type: string | null }) {
  // Reopening goes with closing: one line for the two.
  const keys = Object.keys(t.fields).filter((k) => k !== "a.reopens" || !t.fields["a.closed"]);
  return keys.map((k) => {
    const { was, now } = t.fields[k];
    const say = (v: FieldValue, side: "was" | "now") => {
      if (k === "a.closed") return v ? (closedText(v, t.fields["a.reopens"]?.[side]) ?? "Closed") : "Open";
      if (k === "place") return side === "was" ? (placeText(v) ? "On the map" : "Not on the map") : placeText(was) ? `Moved by ${moved(was, v)}` : placeText(v);
      return factText(v) || "Nothing";
    };
    return (
      <p key={k} className="flex flex-wrap items-center gap-x-2 text-[15px]">
        {!["name", "place", "a.closed"].includes(k) && <span className="text-mut">{detailLabel(k, type)}:</span>}
        <s className="text-mut">{say(was, "was")}</s><ArrowRight size={15} aria-label="becomes" className="text-mut" /><span>{say(now, "now")}</span>
      </p>
    );
  });
}
function moved(a: FieldValue, b: FieldValue): string {
  const [la, lo] = a as [number, number], [lb, lp] = b as [number, number];
  const km = 111.2 * Math.hypot(lb - la, (lp - lo) * Math.cos((la * Math.PI) / 180));
  return km < 1 ? `${Math.round(km * 10) * 100} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`;
}
