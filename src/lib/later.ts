import "server-only";
import { branchOut } from "@/lib/missing-words";
import { category } from "@/lib/categories";
import { closedText } from "@/lib/closed";
import { lineFor } from "@/lib/about";
import { saysCountry } from "@/lib/place-line";
import { createClient } from "@/lib/supabase/server";

export type Place = { /** Of the city, else the code of the country. */ id: string; name: string; code: string | null };
export type Later = {
  id: string; name: string; slug: string; type: string; category: string; note: string | null; closed: string | null;
  lat: number | null; lng: number | null; /** What it is: "Palace", "2023 · 6,181 pieces". */ what: string; /** Its city, else its country. Null for a LEGO set. */ place: Place | null;
};
type Raw = {
  id: string; name: string; slug: string; type: string; category: string; note: string | null; street: string | null; lat: number | null; lng: number | null; town: string | null;
  closed: string | null; reopens: string | null; about: Record<string, unknown> | null; city: { id: string; name: string } | null; countries: { code: string; name: string }[];
};

function whatOf(r: Raw): string {
  const a = r.about ?? {}, kind = a.landmark_type ?? a.museum_type;
  if (r.type === "lego_set") return [a.year, typeof a.pieces === "number" ? `${a.pieces.toLocaleString("en")} pieces` : null].filter(Boolean).join(" · ");
  if (typeof kind === "string" && kind) return r.type === "museum" && !/museum|house|gate|fort/i.test(kind) ? `${kind} museum` : kind;
  // The place stands there already, and what has none says who made it or when.
  return (r.lat === null ? lineFor(r.type, a, r.name).join(" · ") : "") || category(r.type).label;
}

/** Everything you saved for later, newest first. Null when it didn't load. */
export async function getLater(): Promise<Later[] | null> {
  const { data, error } = await (await createClient()).rpc("my_later");
  if (error) return null;
  return (data as Raw[]).map((r) => {
    const land = r.countries.length === 1 ? r.countries[0] : null;
    return {
      id: r.id, name: branchOut(r.type, r.name, r.street), slug: r.slug, type: r.type, category: r.category, note: r.note?.trim() || null, closed: closedText(r.closed, r.reopens),
      lat: r.lat, lng: r.lng, what: whatOf(r),
      place: r.city && !(land && saysCountry(r.type)) ? { ...r.city, code: land?.code ?? null } : land && r.town && !saysCountry(r.type) ? { id: `${land.code} ${r.town}`, name: r.town, code: land.code } : land ? { id: land.code, name: land.name, code: land.code } : null,
    };
  });
}
