import { inStars, type OutOf } from "./rating.ts";
import { sheetFile, type Cell } from "./sheet-file.ts";

/** One log as `my_logs_export()` gives it. */
export type ExportedLog = {
  id: string; name: string; category: string; city: string | null; countries: string[] | null; address: string | null; lat: number | null; lng: number | null;
  status: string; day: string | null; prec: string; rating: number | null; note: string | null; review: string | null; mode: string | null;
  amount: number | null; currency: string | null; fields: Record<string, unknown>; visibility: string; created: string; with: string[] | null; photos: number;
};

const SEES: Record<string, string> = { private: "Only me", friends: "Friends", public: "Everyone" };
const upper = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
const show = (v: unknown): Cell =>
  v === null || v === undefined ? null : typeof v === "number" ? v : typeof v === "boolean" ? (v ? "Yes" : "No") : typeof v === "string" ? v
    : Array.isArray(v) ? v.map(show).join(", ")
    // A venue or an artist.
    : typeof (v as { name?: unknown }).name === "string" ? [(v as { name: string }).name, (v as { city?: string }).city].filter(Boolean).join(", ") : JSON.stringify(v);

/** Something spotted, or a track driven on: no log, but it is yours too. */
export const wayRow = (w: { way: string; created_at: string; occurred_on: string | null; occurred_precision: string; note: string | null; way_photos: unknown[]; name: string; category: string; lat: number | null; lng: number | null }): ExportedLog => ({
  id: "0", name: w.name, category: w.category, city: null, countries: null, address: null, lat: w.lat, lng: w.lng, status: "logged", day: w.occurred_on, prec: w.occurred_precision, rating: null, note: w.note, review: null,
  mode: w.way, amount: null, currency: null, fields: {}, visibility: "private", created: w.created_at, with: null, photos: w.way_photos.length,
});

/** Your logs as a spreadsheet. Columns that would be empty for everything you logged stay out. */
export function logsFile(logs: ExportedLog[], labels: Record<string, string>, outOf: OutOf = 5) {
  const keys = [...new Set(logs.flatMap((l) => Object.keys(l.fields ?? {})))].sort();
  const columns: [string, number, (l: ExportedLog) => Cell, always?: boolean][] = [
    ["Name", 34, (l) => l.name, true],
    ["Category", 20, (l) => l.category, true],
    ["City", 18, (l) => l.city],
    ["Country", 20, (l) => l.countries?.join(", ")],
    ["Status", 12, (l) => (l.status === "wishlisted" ? "For later" : "Done"), true],
    // As exact as you gave it: a year, a month or a day.
    ["When", 12, (l) => l.day && l.day.slice(0, l.prec === "year" ? 4 : l.prec === "month" ? 7 : 10), true],
    [outOf === 10 ? "Rating out of 10" : "Stars", outOf === 10 ? 16 : 8, (l) => l.rating && (outOf === 10 ? l.rating : inStars(l.rating))],
    ["Note", 40, (l) => l.note],
    ["Review", 40, (l) => l.review],
    ["With", 20, (l) => l.with?.join(", ")],
    ["How", 12, (l) => l.mode && upper(l.mode)],
    ["Amount", 10, (l) => l.amount],
    ["Currency", 10, (l) => l.currency],
    ...keys.map((k): [string, number, (l: ExportedLog) => Cell] => [labels[k] ?? upper(k.replace(/_/g, " ")), 18, (l) => show(l.fields?.[k])]),
    ["Photos", 8, (l) => l.photos || null],
    ["Who sees it", 12, (l) => SEES[l.visibility] ?? l.visibility, true],
    ["Address", 34, (l) => l.address],
    ["Latitude", 12, (l) => l.lat],
    ["Longitude", 12, (l) => l.lng],
    ["Added", 12, (l) => l.created.slice(0, 10), true],
  ];
  const rows = logs.map((l) => columns.map((c) => c[2](l)));
  const used = columns.map((c, i) => c[3] || rows.some((r) => r[i] !== null && r[i] !== undefined && r[i] !== ""));
  return sheetFile("Logs", [columns.map((c) => c[0]), ...rows].map((r) => r.filter((_, i) => used[i])), columns.filter((_, i) => used[i]).map((c) => c[1]));
}
