import type { Bundle, EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

const QUERY = `
SELECT DISTINCT ?park WHERE {
  ?park wdt:P31/wdt:P279* wd:Q46169 ; wdt:P17 ?country .
}`;

export async function buildNationalParks(): Promise<Bundle> {
  const parks = await wd.fetchItems(
    (await wd.sparql(QUERY)).map((row) => row.park),
    ["P17", "P625", "P757", ...wd.END_PROPERTIES],
  );
  const codes = await wd.isoCodes([...parks.values()].flatMap((park) => wd.values(park, "P17")));
  return nationalParksBundle(parks, codes);
}

/** Parks that are, as a whole, a World Heritage site that carries no Wikidata id in the database. */
const SAME_AS_HERITAGE: Record<string, string> = { Q3364446: "100" }; // Durmitor

export function nationalParksBundle(
  parks: Map<string, wd.Item>,
  isoByCountry: Map<string, string>,
): Bundle {
  const entities: EntityInput[] = [];
  const review: string[] = [];
  const namesSeen = new Set<string>();

  for (const park of parks.values()) {
    const { name } = park;
    if (!name) {
      review.push(`${park.id}: no English name, left out`);
      continue;
    }
    if (wd.hasEnded(park)) {
      review.push(`${name} [${park.id}]: no longer exists, left out`);
      continue;
    }
    const countries = [
      ...new Set(wd.values(park, "P17").flatMap((id) => isoByCountry.get(id) ?? [])),
    ];
    if (countries.length === 0) {
      review.push(`${name} [${park.id}]: no current country, left out`);
      continue;
    }

    // A park with its own World Heritage number is matched to that site by QID when it is loaded.
    // Any other link between a park and a site needs a person to decide, so it is only listed.
    const heritageRefs = wd.values(park, "P757").map(plainHeritageRef);
    if (heritageRefs.length > 0) {
      review.push(`${name} [${park.id}]: World Heritage number ${heritageRefs.join(", ")}`);
    }

    if (!/park|parque|parc/i.test(name)) {
      review.push(`${name} [${park.id}]: name does not say it is a park, kept`);
    }
    const sameName = `${name}|${countries.join()}`;
    if (namesSeen.has(sameName)) {
      review.push(`${name} [${park.id}]: another park in the same country has this name, kept`);
    }
    namesSeen.add(sameName);

    const position = wd.coordinates(park);
    if (!position) review.push(`${name} [${park.id}]: no coordinates, kept`);
    entities.push({
      qid: park.id,
      name,
      lat: position?.lat ?? null,
      lng: position?.lng ?? null,
      aliases: park.aliases,
      attributes: heritageRefs.length > 0 ? { whs_refs: heritageRefs } : {},
      countries,
      ...(SAME_AS_HERITAGE[park.id] ? { whsRef: SAME_AS_HERITAGE[park.id] } : {}),
    });
  }

  return {
    catalogueKey: "national_parks",
    entityTypeKey: "national_park",
    builtAt: new Date().toISOString(),
    entities,
    review,
    expected: { min: 1500, max: 6000 },
  };
}

/** "400bis" and "1342rev-003" are later editions of 400 and 1342-003. */
function plainHeritageRef(ref: string): string {
  return ref.replace(/^(\d+)[a-z]+/i, "$1");
}
