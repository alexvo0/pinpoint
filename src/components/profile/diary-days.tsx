"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretDown, Lock } from "@phosphor-icons/react";
import { CategoryIcon } from "@/components/icon";
import { RatingStars } from "@/components/rating";
import { category, headingOf, hueVars } from "@/lib/categories";
import type { DiaryDay, DiaryLine } from "@/lib/diary-days";
import { chainIn } from "@/lib/missing-words";
import type { DiaryRow } from "@/lib/profile";

/** How many of one line show when it opens; the diary has the rest. */
const MOST = 20;
const LINE = "flex min-h-[50px] w-full items-center gap-3 rounded-tile px-1 py-1 text-left hover:bg-card focus-visible:-outline-offset-2";

function Icon({ type }: { type: string }) {
  const look = category(type), v = hueVars(look.hue);
  return <span aria-hidden className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-full" style={{ background: v.tint, color: v.deep }}><CategoryIcon name={look.icon} size={16} /></span>;
}

function One({ r, bare = false }: { r: DiaryRow; /** Under a line that has the icon already. */ bare?: boolean }) {
  return (
    <Link href={`/e/${r.entityId}/${r.slug}`} className={bare ? "flex min-h-11 items-center gap-3 rounded-tile px-1 hover:bg-card focus-visible:-outline-offset-2" : LINE}>
      {!bare && <Icon type={r.type} />}
      <span className="min-w-0 flex-1">
        <span className={`line-clamp-2 text-[15px] leading-snug ${bare ? "" : "font-medium"}`}>{bare ? r.name.replace(/^[^,]*, /, (c) => (chainIn(r.type, r.name) ? "" : c)) : r.name}</span>
        {r.place && <span className="block truncate text-[13px] text-mut">{r.place}</span>}
      </span>
      {r.private && <Lock size={14} role="img" aria-label="Only you see this" className="shrink-0 text-mut" />}
      {r.rating ? <RatingStars value={r.rating} /> : null}
    </Link>
  );
}

/** Several of one kind on the same day: "McDonald's, 12 places". */
function Several({ line: { type, rows }, last }: { line: DiaryLine; /** The rows that came along end here, so there may be more. */ last: boolean }) {
  const [open, setOpen] = useState(false);
  const chain = chainIn(type, rows[0].name), names = [...new Set(rows.flatMap((r) => (chain ? r.place : r.name) ?? []))];
  const n = `${rows.length}${last ? "+" : ""}`;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={LINE}>
        <Icon type={type} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium leading-snug">{chain?.name.replace("'", "\u2019") ?? headingOf(type)}<span className="font-normal text-mut">, {n}{chain && " places"}</span></span>
          {!open && names.length > 0 && <span className="block truncate text-[13px] text-mut">{names.slice(0, 3).join(", ")}{names.length > 3 && " and more"}</span>}
        </span>
        <CaretDown size={15} aria-hidden className={`mr-1 shrink-0 text-mut transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="ml-[43px]">
          {rows.slice(0, MOST).map((r) => <li key={r.id}><One r={r} bare /></li>)}
          {(rows.length > MOST || last) && <li><Link href="/diary" className="inline-flex min-h-11 items-center px-1 text-[15px] font-medium text-acc">See all in your diary</Link></li>}
        </ul>
      )}
    </>
  );
}

/** The top of your diary on your profile, day by day. */
export function DiaryDays({ days, last }: { days: DiaryDay[]; /** The id of the last log that came along, when there are more. */ last: string | null }) {
  return (
    <div className="space-y-4">
      {days.map((d) => (
        <section key={d.title} aria-label={d.title}>
          <h3 className="mb-1 px-1 text-[13px] font-medium text-mut">{d.title}</h3>
          <ul>{d.lines.map((l) => <li key={l.key}>{l.rows.length > 1 ? <Several line={l} last={l.rows.some((r) => r.id === last)} /> : <One r={l.rows[0]} />}</li>)}</ul>
        </section>
      ))}
    </div>
  );
}
