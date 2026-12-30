import { toHalf } from "./rating.ts";
import { readSaw } from "@/lib/venues";
import { CURRENCIES, type Price } from "@/lib/currency";

export type LogInput = {
  entityId: string;
  /** Edit exactly this log: the form came filled in with it, so every field is written as sent. */
  logId?: string;
  /** A new visit, never the details of a bare tick. */
  another?: boolean;
  status: "logged" | "wishlisted";
  year?: number | null; month?: number | null; day?: number | null;
  rating?: number | null; note?: string; private?: boolean;
  mode?: string | null;
  companions?: string[];
  fields?: Record<string, unknown>;
  /** What you paid. Null takes it off. */ price?: Price | null;
};

const MODES = new Set(["driven", "owned", "passenger", "attended", "watched", "default"]);
const FIELD_KEYS = new Set(["series", "stand", "progress", "best_dish", "venue", "acts", "generation", "flight", "cabin", "division", "version", "lap_time", "finish_time", "saw"]);

/** What a form or a phone sent, cleaned: the row `my_save_log()` takes, without the thing itself. */
export function cleanLog(input: Omit<LogInput, "entityId">) {
  let on: string | null = null;
  let precision: "unknown" | "year" | "month" | "day" = "unknown";
  const y = input.year ?? null;
  if (y && y >= 1900 && y <= 2100) {
    const m = input.month && input.month >= 1 && input.month <= 12 ? input.month : null;
    const d = m && input.day && input.day >= 1 ? Math.min(input.day, new Date(y, m, 0).getDate()) : null;
    on = `${y}-${String(m ?? 1).padStart(2, "0")}-${String(d ?? 1).padStart(2, "0")}`;
    precision = d ? "day" : m ? "month" : "year";
  }
  const rating = input.rating && input.rating >= 1 && input.rating <= 10 ? toHalf(input.rating) : null;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input.fields ?? {})) {
    if (FIELD_KEYS.has(k) && v !== "" && v != null) fields[k] = v;
  }
  if ("saw" in fields) { const saw = readSaw(fields.saw); if (saw.length) fields.saw = saw; else delete fields.saw; }
  const paid = input.price && Number(input.price.amount);
  const price = paid && paid > 0 && paid < 1e10 && CURRENCIES.includes(input.price!.currency) ? { amount: Math.round(paid * 100) / 100, currency: input.price!.currency } : null;
  return {
    another: input.another === true, status: input.status === "wishlisted" ? "wishlisted" : "logged",
    on, precision, rating, note: String(input.note ?? "").trim().slice(0, 2000) || null, visibility: input.private ? "private" : "friends",
    mode: input.mode && MODES.has(input.mode) ? input.mode : "default", fields, price,
    with: (Array.isArray(input.companions) ? input.companions : []).map((n) => String(n).trim().slice(0, 80)).filter(Boolean).slice(0, 20),
  };
}
