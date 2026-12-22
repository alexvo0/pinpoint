import type { Bundle, EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/**
 * Finds every place with an ISO country code and its current capital. That includes territories:
 * the loader keeps only the capitals of countries that are in the database, so the country list
 * is decided in one place.
 */
const QUERY = `
SELECT DISTINCT ?country WHERE {
  ?country wdt:P297 ?iso ; wdt:P36 ?capital .
}`;

export async function buildCapitals(): Promise<Bundle> {
  const countryIds = (await wd.sparql(QUERY)).map((row) => row.country);
  const countries = await wd.fetchItems(countryIds, ["P297", "P36", ...wd.END_PROPERTIES]);
  const capitals = await wd.fetchItems(
    [...countries.values()].flatMap((country) => wd.values(country, "P36")),
    ["P625"],
  );
  return capitalsBundle(countries, capitals);
}

/** Capitals that are, as a whole, a World Heritage site that carries no Wikidata id in the database. */
const SAME_AS_HERITAGE: Record<string, string> = { Q23800: "131" }; // Valletta

export function capitalsBundle(countries: Map<string, wd.Item>, capitals: Map<string, wd.Item>): Bundle {
  const byQid = new Map<string, EntityInput>();
  const review: string[] = [];

  for (const country of countries.values()) {
    const iso2 = wd.values(country, "P297")[0];
    if (!iso2 || wd.hasEnded(country)) continue;
    const countryLabel = `${country.name ?? country.id} (${iso2})`;

    const capitalIds = wd.values(country, "P36");
    if (capitalIds.length !== 1) {
      const names = capitalIds.map((id) => capitals.get(id)?.name ?? id);
      review.push(`${countryLabel}: ${capitalIds.length} current capitals: ${names.join(", ")}`);
    }
    for (const id of capitalIds) {
      const capital = capitals.get(id);
      if (!capital?.name) {
        review.push(`${countryLabel}: capital ${id} has no English name, left out`);
        continue;
      }
      const known = byQid.get(id);
      if (known) {
        if (!known.countries.includes(iso2)) known.countries.push(iso2);
        continue;
      }
      const position = wd.coordinates(capital);
      byQid.set(id, {
        qid: id,
        name: capital.name,
        lat: position?.lat ?? null,
        lng: position?.lng ?? null,
        aliases: capital.aliases,
        attributes: {},
        countries: [iso2],
        ...(SAME_AS_HERITAGE[id] ? { whsRef: SAME_AS_HERITAGE[id] } : {}),
      });
    }
  }

  return {
    catalogueKey: "capitals",
    entityTypeKey: "city",
    builtAt: new Date().toISOString(),
    entities: [...byQid.values()],
    review,
    expected: { min: 190, max: 270 },
  };
}
