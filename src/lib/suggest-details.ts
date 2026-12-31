import "server-only";
import { createClient } from "@/lib/supabase/server";
import { detailLabel, factFields, factText, FIXED_CATEGORIES, type FactKind, type Fields } from "@/lib/facts";
import { answersFor, answerText, type SetAnswers } from "@/lib/answers";
import { sharedAnswers } from "@/lib/shared";
import { withoutSports } from "@/lib/venues";

type Option = { key: string; name: string };
/** One detail someone can suggest an edit to. `now` is what it says today, empty when it is not filled in yet. */
export type Detail = { key: string; label: string; now: string; input: FactKind | "line" | "alias" | "countries" | "place" | "category" | "photo"; /** What it can say, when that is set. */ answers?: string[] };
export type ThingDetails = { details: Detail[]; countries: Option[]; codes: string[]; categories: Option[]; /** The key of its category. */ type: string };

/** Everything there is to say about a thing, filled in or not. Read when someone opens "Suggest an edit", not with the page. */
export async function thingDetails(id: number): Promise<ThingDetails | null> {
  const supabase = await createClient();
  const set = sharedAnswers().catch((): SetAnswers => ({}));
  const [{ data: e }, { data: aliases }, { data: own }, { data: photo }, { data: countries }, { data: categories }, { data: usesRow }] = await Promise.all([
    supabase.from("entities").select("canonical_name,summary,lat,attributes,entity_types(key,name,primitive)").eq("id", id).maybeSingle(),
    supabase.from("entity_aliases").select("alias").eq("entity_id", id).order("alias").limit(50),
    supabase.rpc("thing_countries", { p_id: id }),
    supabase.from("entity_images").select("kind").eq("entity_id", id).maybeSingle(),
    supabase.from("entities").select("natural_key,canonical_name").eq("source", "iso3166").not("natural_key", "like", "%-%").order("canonical_name").limit(400),
    supabase.from("entity_types").select("key,name").is("merged_into_id", null).neq("used_for", "lists").order("name"),
    // Only for venues; empty for anything else.
    supabase.rpc("venue_uses", { p_ids: [id] }),
  ]);
  if (!e) return null;
  const all = await set;
  const type = (e as unknown as { entity_types: { key: string; name: string; primitive: string } }).entity_types;
  const fields: Fields = Object.fromEntries(Object.entries((e.attributes ?? {}) as Fields).map(([k, v]) => [`a.${k}`, v]));
  const at = (own ?? []) as { code: string; name: string }[];
  // Films and cars are nowhere, unless one of them happens to have a place.
  const somewhere = type.primitive === "place" || type.primitive === "event" || at.length > 0 || e.lat != null;
  // Clubs only where sports are played, and when it reopens only once it is closed.
  const not = [...(withoutSports(((usesRow ?? []) as { uses: string[] }[])[0]?.uses) ? ["clubs"] : []), ...(factText(fields["a.closed"]) ? [] : ["reopens"])];
  const d = (key: string, now: string, input: Detail["input"]): Detail => ({ key, label: detailLabel(key, type.key), now, input });

  const details = [
    d("name", e.canonical_name as string, "text"),
    d("aliases", ((aliases ?? []) as { alias: string }[]).map((a) => a.alias).join(", "), "alias"),
    ...(somewhere && !["country", "continent", "territory"].includes(type.key) ? [d("countries", at.map((c) => c.name).join(", "), "countries")] : []),
    ...(somewhere ? [d("place", e.lat == null ? "" : "On the map", "place")] : []),
    ...factFields(type.key, fields, not).map((f): Detail => { const answers = answersFor(all, type.key, f.key); return { key: f.key, label: f.label, now: answerText(fields[f.key], answers), input: f.kind, ...(answers && { answers }) }; }),
    ...(FIXED_CATEGORIES.includes(type.key) ? [] : [d("category", type.name, "category")]),
    d("summary", (e.summary as string | null) ?? "", "line"),
    d("photo", photo ? "There is one" : "", "photo"),
  ];
  return {
    details, type: type.key, codes: at.map((c) => c.code),
    countries: ((countries ?? []) as { natural_key: string; canonical_name: string }[]).map((c) => ({ key: c.natural_key, name: c.canonical_name })),
    categories: ((categories ?? []) as Option[]).filter((c) => !FIXED_CATEGORIES.includes(c.key)),
  };
}
