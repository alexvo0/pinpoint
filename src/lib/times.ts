import type { FieldDef } from "./data.ts";

/**
 * A best lap and a finish time are typed in three boxes, so nobody types a dot or colon wrong (Alex, 31 Dec 2026). They stay the
 * words they were in `logs.fields`: "0:45.312" and "3:58:20".
 */
export type TimeKind = "lap" | "finish";
export type Parts = [string, string, string];
export const timeKind = (key: string): TimeKind | null => (key === "lap_time" ? "lap" : key === "finish_time" ? "finish" : null);
export const NO_TIME: Parts = ["", "", ""];
/** How many digits go in each box. */
export const digits = (kind: TimeKind, long: boolean): [number, number, number] => (kind === "lap" ? [1, 2, 3] : [long ? 2 : 1, 2, 2]);

/** What was filled in before, for the boxes. Null when it is no time we can read: then those words stay as they are. */
export function readTime(kind: TimeKind, said: string): Parts | null {
  const t = said.trim().replace(",", ".");
  if (kind === "lap") {
    const m = /^(?:(\d):)?(\d{1,2})(?:\.(\d{1,3}))?$/.exec(t) ?? /^(\d)\.(\d{2})\.(\d{1,3})$/.exec(t);
    return m && Number(m[2]) < 60 ? [m[1] ?? "0", m[2].padStart(2, "0"), m[3] ?? ""] : null;
  }
  const m = /^(?:(\d{1,2})[:.])(\d{1,2})[:.](\d{2})$/.exec(t);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 && Number(m[3]) < 60 ? [String(Number(m[1])), m[2].padStart(2, "0"), m[3]] : null;
}

/** What the boxes say, to keep. Null while it isn't a whole time yet: then what was there stays. Empty: it comes off. */
export function timeText(kind: TimeKind, [a, b, c]: Parts): string | null {
  if (!a && !b && !c) return "";
  // One digit can still become two; leaving the box makes it "07".
  if (b.length < 2 || !Number(a + b + c)) return null;
  if (kind === "lap") return `${Number(a)}:${b}${c && `.${c}`}`;
  return c.length === 1 ? null : `${Number(a)}:${b}:${c || "00"}`;
}

/** Something typed in box `i`: what the boxes say now and which one is next. `long`: hours of two digits, for a race that takes a day. */
export function typeTime(kind: TimeKind, parts: Parts, i: number, typed: string, long = false): { parts: Parts; next: number } {
  const whole = /\d\D+\d/.test(typed.trim()) ? readTime(kind, typed) : null;
  if (whole) return { parts: whole, next: 2 };
  const size = digits(kind, long)[i], now: Parts = [...parts];
  let d = typed.replace(/\D/g, "").slice(0, size), next = i;
  const minute = i === 1 || (kind === "finish" && i === 2);
  if (minute && Number(d) > 59) {
    // 75 seconds is 1:15. With something in the first box there is no such number, and the second digit doesn't go in.
    if (i === 1 && !Number(now[0])) { now[0] = "1"; d = String(Number(d) - 60).padStart(2, "0"); } else d = d[0];
  }
  if (kind === "finish" && i === 0 && d.length === 2 && Number(d) > 23) {
    // After 2 hours the 5 can only be of the minutes.
    now[0] = d[0]; now[1] = d[1];
    return { parts: now, next: 1 };
  }
  now[i] = d;
  const full = d.length === size || (kind === "finish" && i === 0 && Number(d) > 2);
  // A dot, colon or space after it goes on as well.
  if (i < 2 && d && (full || /[.,: ]$/.test(typed))) next = i + 1;
  if (next > i && minute) now[i] = now[i].padStart(2, "0");
  return { parts: now, next };
}
/** Leaving a box: 7 seconds is 07. */
export const leaveTime = (kind: TimeKind, parts: Parts, i: number): Parts =>
  (parts[i].length === 1 && (i === 1 || (kind === "finish" && i === 2)) ? parts.map((p, n) => (n === i ? `0${p}` : p)) as Parts : parts);

/** Races that easily take ten hours. */
const ALL_DAY = new Set(["Ultramarathon", "Full distance"]), DAY_SPORTS = new Set(["climb", "ski_resort"]);
/**
 * The questions about a time that fit this thing. A lap on a race track is only for who drove there (Alex, 31 Dec 2026); on
 * karting tracks everybody does. What is filled in already always shows. `long`: a lap over a minute, a race of ten hours.
 */
export function askTimes(fields: FieldDef[], type: string | null, { attributes = {}, driven = false, filled = false }: { attributes?: Record<string, unknown>; driven?: boolean; filled?: boolean } = {}): FieldDef[] {
  const track = type === "race_track", day = ALL_DAY.has(String(attributes.distance)) || DAY_SPORTS.has(String(attributes.sport));
  return fields.flatMap((f) => (f.key === "lap_time" ? (track ? (driven || filled ? [{ ...f, long: true }] : []) : [f]) : f.key === "finish_time" && day ? [{ ...f, long: true }] : [f]));
}
