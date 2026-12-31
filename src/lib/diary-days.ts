import { chainIn } from "./missing-words.ts";
import type { DiaryRow } from "@/lib/profile";

const DAY = 86_400_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** From so many of one kind on one day they are one line, which opens. */
const MANY = 3;

/** "Today", "Saturday 26 December", "12 December", "November", "3 May 2024", "2019". */
export function dayTitle(r: Pick<DiaryRow, "day" | "prec" | "year" | "date" | "shortDate">, today: string): string {
  if (!r.day || !r.date) return "Without a date";
  if (r.prec === "day") {
    const ago = Math.round((Date.parse(today) - Date.parse(r.day)) / DAY);
    if (ago === 0) return "Today";
    if (ago === 1) return "Yesterday";
    if (ago > 1 && ago < 7) return `${WEEKDAYS[new Date(r.day).getUTCDay()]} ${r.shortDate}`;
  }
  return r.prec !== "year" && r.year === Number(today.slice(0, 4)) ? r.shortDate! : r.date;
}

/** One log, or several of one kind on the same day, or of one chain. */
export type DiaryLine = { key: string; type: string; rows: DiaryRow[] };
export type DiaryDay = { title: string; lines: DiaryLine[] };

/** The newest logs per day, newest first, in at most `most` lines (Alex, 28 Dec 2026: twelve restaurants of one trip pushed everything else away). */
export function diaryDays(rows: DiaryRow[], today: string, most = 6): DiaryDay[] {
  const days = new Map<string, Map<string, DiaryRow[]>>();
  for (const r of rows) {
    const title = dayTitle(r, today), kinds = days.get(title) ?? new Map<string, DiaryRow[]>();
    const of = chainIn(r.type, r.name)?.name ?? r.type;
    kinds.set(of, [...(kinds.get(of) ?? []), r]);
    days.set(title, kinds);
  }
  let left = most;
  const out: DiaryDay[] = [];
  for (const [title, kinds] of days) {
    const lines = [...kinds.values()].flatMap((of) => (of.length >= MANY ? [{ key: of[0].id, type: of[0].type, rows: of }] : of.map((r) => ({ key: r.id, type: r.type, rows: [r] })))).slice(0, left);
    if (lines.length) out.push({ title, lines });
    left -= lines.length;
    if (left <= 0) break;
  }
  return out;
}
