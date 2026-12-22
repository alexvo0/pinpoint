"use client";

import { useId, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ArrowSquareOut, DotsThree, ListBullets, X } from "@phosphor-icons/react";
import { ListMark } from "@/components/list-mark";
import type { Mark } from "@/lib/list-mark";
import { APP_NAME } from "@/lib/site";

export type About = {
  by: { kind: "pinpoint" | "person" | "organisation"; name: string; url: string | null };
  source: { org: string | null; note: string | null; url: string | null } | null;
  data: { text: string; licence: string | null; url: string | null } | null;
};

function Round({ children, dashed }: { children?: ReactNode; dashed?: boolean }) {
  return (
    <span aria-hidden className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${dashed ? "border-2 border-dashed border-ring" : "bg-rg"}`}>
      {children}
    </span>
  );
}
/** "The 50" gives 50, "MICHELIN Guide" gives M. */
const initial = (name: string) => {
  const n = name.replace(/^The /i, "");
  return /^\d{1,2}(?!\d)/.exec(n)?.[0] ?? n.charAt(0).toUpperCase();
};

function Item({ icon, title, sub, url, quiet }: { icon: ReactNode; title: string; sub?: string | null; url?: string | null; quiet?: boolean }) {
  const body = (
    <>
      <span className="inline-flex w-8 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block font-medium ${quiet ? "text-mut" : ""}`}>{title}</span>
        {sub && <span className="block text-sm text-mut">{sub}</span>}
      </span>
    </>
  );
  const row = "flex min-h-16 items-center gap-3 py-2.5";
  return (
    <li className="border-b border-line last:border-b-0">
      {!url ? <div className={row}>{body}</div>
        : url.startsWith("/") ? <Link href={url} className={`${row} hover:text-acc`}>{body}</Link>
        : (
          <a href={url} target="_blank" rel="noopener noreferrer" className={`${row} hover:text-acc`}>
            {body}<ArrowSquareOut size={20} className="shrink-0 text-mut" aria-label="Opens another site" />
          </a>
        )}
    </li>
  );
}

/** Three dots on a list: who made it, whose list it follows, and who approved it. */
export function ListAbout({ mark, about }: { mark: Mark | null; about: About }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { by, source, data } = about;
  // The organisation that could approve this list: its maker, or the one it follows.
  const org = by.kind === "organisation" ? by.name : source?.org ?? null;
  return (
    <>
      <button type="button" aria-label="Who is behind this list" aria-haspopup="dialog" onClick={() => ref.current?.showModal()}
        className="-ml-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-segb">
        <DotsThree size={26} weight="bold" aria-hidden />
      </button>
      <dialog ref={ref} aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="mx-auto mb-2 mt-auto max-h-[85dvh] w-[calc(100%-16px)] max-w-[440px] rounded-sheet border border-cl bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40 desk:my-auto">
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={id} className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">Who is behind this list?</h2>
            <button type="button" aria-label="Close" onClick={() => ref.current?.close()}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} aria-hidden /></button>
          </div>
          <ul className="mt-2">
            <Item icon={by.kind === "pinpoint" ? <ListMark mark="pinpoint" size={30} /> : <Round>{initial(by.name)}</Round>}
              title={by.name} sub="made this list" url={by.url} />
            {source && (
              <Item icon={<Round>{source.org ? initial(source.org) : <ListBullets size={17} />}</Round>}
                title={source.org ?? "Based on"} sub={source.org ? `made the original${source.note ? `: ${source.note}` : ""}` : source.note} url={source.url} />
            )}
            {mark && by.kind !== "pinpoint" && mark !== "organisation" && (
              <Item icon={<ListMark mark={mark} size={30} />} title={mark === "approved" ? `Approved by ${APP_NAME}` : `Not approved by ${APP_NAME}`} />
            )}
            {mark === "organisation" ? <Item icon={<ListMark mark="organisation" size={30} />} title={`Approved by ${org ?? "the organisation"}`} />
              : org && mark && <Item quiet icon={<Round dashed />} title={`${org} has not checked this list`} sub="A gold mark shows here if they do" />}
          </ul>
          {data && (
            <p className="mt-3 text-[13px] text-mut">
              Data: {data.text.replace(/\.$/, "")}{data.licence && <>, {data.licence}</>}.
              {data.url && <> <a href={data.url} className="underline" rel="noopener noreferrer" target="_blank">See the data</a></>}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
