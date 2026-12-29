import "server-only";
import { APP_NAME, SITE_URL } from "@/lib/site";
import { KINDS_THERE, readFound, type Entity } from "@/lib/name-found";
import type { FoundName } from "@/lib/admin-types";

const ask = async (params: Record<string, string>): Promise<unknown> => {
  const res = await fetch(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: "json", maxlag: "5", ...params })}`, { headers: { "User-Agent": `${APP_NAME} (${SITE_URL})` }, cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`wikidata: ${res.status}`);
  const data = await res.json() as { error?: { code: string } };
  if (data.error) throw new Error(`wikidata: ${data.error.code}`);
  return data;
};
/** What Wikidata knows by this name, of this kind first. Only the name goes out. Null: nothing. Throws when it doesn't answer. */
export async function lookUp(name: string, type: string): Promise<FoundName | null> {
  if (!KINDS_THERE[type]) return null;
  const { search } = await ask({ action: "wbsearchentities", search: name.slice(0, 200), language: "en", uselang: "en", type: "item", limit: "30" }) as { search?: { id: string }[] };
  if (!search?.length) return null;
  const { entities } = await ask({ action: "wbgetentities", ids: search.map((s) => s.id).join("|"), props: "labels|claims" }) as { entities?: Record<string, Entity> };
  return readFound(search.flatMap((s) => entities?.[s.id] ?? []), name, type, new Date().getFullYear());
}
