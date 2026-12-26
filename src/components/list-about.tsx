"use client";

import { useId, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { ArrowSquareOut, InstagramLogo, ListBullets, X } from "@phosphor-icons/react";
import { Panel } from "@/components/panel";
import { ListMark } from "@/components/list-mark";
import { onInstagram, type Mark } from "@/lib/list-mark";
import { APP_NAME } from "@/lib/site";

export type About = {
  /** The line about it, when the page itself leaves it out. */ line: string | null; /** Made by computer, and nobody of ours looked at it yet. */ unchecked: boolean;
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
        <span className={`block font-medium ${quiet ? "text-mut" : ""}`}>{title}{onInstagram(url) && <InstagramLogo size={17} role="img" aria-label="on Instagram" className="ml-1.5 inline align-[-3px] text-mut" />}</span>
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

/** Panel with who made a list, whose list it follows, and who approved it. Open it with `ref.current.showModal()`. */
export function ListAbout({ ref, mark, about }: { ref: RefObject<HTMLDialogElement | null>; mark: Mark | null; about: About }) {
  const id = useId();
  const { by, source, data } = about;
  // A list of ours with only facts: who made it says nothing about it (Alex, 26 Dec 2026).
  const facts = by.kind === "pinpoint" && !mark;
  // The organisation that could approve this list: its maker, or the one it follows.
  const org = by.kind === "organisation" ? by.name : source?.org ?? null;
  return (
    <Panel ref={ref} aria-labelledby={id}>
      <div className="p-5 pt-2 desk:pt-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id={id} className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">About this list</h2>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} aria-hidden /></button>
        </div>
        {about.line && <p className="mt-1.5 text-mut">{about.line}</p>}
        <ul className="mt-2 empty:hidden">
          {!facts && <Item icon={by.kind === "pinpoint" ? <ListMark mark="pinpoint" size={30} /> : <Round>{initial(by.name)}</Round>}
            title={by.name} sub="made this list" url={by.url} />}
          {source && (
            <Item icon={<Round>{source.org ? initial(source.org) : <ListBullets size={17} />}</Round>}
              title={source.org ?? "Based on"} sub={source.org ? `made the original${source.note ? `: ${source.note}` : ""}` : source.note} url={source.url} />
          )}
          {about.unchecked && !facts && <Item icon={<Round dashed />} title="Made by computer, not checked yet" sub="See something wrong? Suggest an edit" />}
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
    </Panel>
  );
}
