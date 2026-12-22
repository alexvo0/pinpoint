import type { Bundle, EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/**
 * The men's top leagues whose grounds are on the list. Wikidata has no reliable marker for "top
 * league" (it calls El Salvador's third division a first level), so the leagues are picked by hand.
 * To add one, add its Wikidata id and run the build again.
 */
export const LEAGUES: Record<string, string> = {
  Q9448: "England",
  Q14377162: "Scotland",
  Q324867: "Spain",
  Q15804: "Italy",
  Q82595: "Germany",
  Q13394: "France",
  Q182994: "Portugal",
  Q167541: "Netherlands",
  Q216022: "Belgium",
  Q485568: "Turkey",
  Q219592: "Austria",
  Q202699: "Switzerland",
  Q204752: "Denmark",
  Q201671: "Norway",
  Q202243: "Sweden",
  Q44763: "Poland",
  Q217016: "Czechia",
  Q235114: "Greece",
  Q162604: "Croatia",
  Q235307: "Serbia",
  Q18543: "United States and Canada",
  Q764690: "Mexico",
  Q206813: "Brazil",
  Q223170: "Argentina",
  Q1033349: "Colombia",
  Q606832: "Chile",
  Q287453: "Uruguay",
  Q276445: "Japan",
  Q2386334: "South Korea",
  Q255633: "Saudi Arabia",
  Q219586: "Australia and New Zealand",
  Q16056559: "South Africa",
  Q680619: "Egypt",
  Q570246: "Morocco",
};

/** Clubs whose ground is out of date on Wikidata: club id to current ground id. Remove once fixed there. */
const GROUND_CORRECTIONS: Record<string, string> = {
  Q19571: "Q4961609", // Brentford: Brentford Community Stadium
  Q18232: "Q1708705", // Gent: Ghelamco Arena, now Planet Group Arena
  Q732002: "Q285074", // Royal Antwerp: Bosuilstadion
  Q639723: "Q18822195", // Häcken: Bravida Arena
  Q496190: "Q17778488", // Kristiansund: Kristiansund Stadion
  Q719722: "Q991407", // O'Higgins: Estadio El Teniente, not the training ground
  Q1270141: "Q134713646", // FAR Rabat: Prince Moulay Abdellah Stadium, as rebuilt
};

const SEASON_OF_A_CLUB = "Q1539532";
const MIN_GROUNDS_PER_LEAGUE = 8;

/** One query per league: several in one query can take longer than Wikidata allows. */
async function findClubs(): Promise<string[]> {
  const clubs: string[] = [];
  for (const id of Object.keys(LEAGUES)) {
    const rows = await wd.sparql(
      `SELECT DISTINCT ?club WHERE {
        ?club wdt:P118 wd:${id} ; wdt:P115 ?venue .
        MINUS { ?club wdt:P31 wd:${SEASON_OF_A_CLUB} }
      }`,
    );
    clubs.push(...rows.map((row) => row.club));
  }
  return clubs;
}

function groundsOf(club: wd.Item): string[] {
  const corrected = GROUND_CORRECTIONS[club.id];
  return corrected ? [corrected] : wd.values(club, "P115");
}

export async function buildStadiums(): Promise<Bundle> {
  const clubs = await wd.fetchItems(await findClubs(), ["P115", "P118", ...wd.END_PROPERTIES]);
  const venues = await wd.fetchItems(
    [...clubs.values()].flatMap(groundsOf),
    ["P17", "P625", "P1083", ...wd.END_PROPERTIES],
  );
  const codes = await wd.isoCodes([...venues.values()].flatMap((venue) => wd.values(venue, "P17")));
  return stadiumsBundle(LEAGUES, clubs, venues, codes);
}

/** Wikidata has a few capacities in thousands, such as 20 for a stadium of about 14,000. */
function plausibleCapacity(venue: wd.Item): number | null {
  const capacity = wd.maxNumber(venue, "P1083");
  return capacity !== null && capacity >= 1000 ? capacity : null;
}

export function stadiumsBundle(
  leagues: Record<string, string>,
  clubs: Map<string, wd.Item>,
  venues: Map<string, wd.Item>,
  isoByCountry: Map<string, string>,
): Bundle {
  const byQid = new Map<string, EntityInput & { attributes: { clubs: string[] } }>();
  const groundsByLeague = new Map(Object.keys(leagues).map((id) => [id, new Set<string>()]));
  const review: string[] = [];

  for (const club of clubs.values()) {
    const leagueId = wd.values(club, "P118").find((id) => groundsByLeague.has(id));
    if (!club.name || !leagueId || wd.hasEnded(club)) continue;

    const venueIds = groundsOf(club);
    if (venueIds.length > 1) {
      const names = venueIds.map((id) => venues.get(id)?.name ?? id);
      review.push(`${club.name}: ${venueIds.length} current grounds: ${names.join(", ")}`);
    }
    for (const id of venueIds) {
      const venue = venues.get(id);
      if (!venue || wd.hasEnded(venue)) {
        review.push(`${venue?.name ?? id} [${id}], ground of ${club.name}: closed, left out`);
        continue;
      }
      const countries = [
        ...new Set(wd.values(venue, "P17").flatMap((country) => isoByCountry.get(country) ?? [])),
      ];
      if (!venue.name || countries.length === 0) {
        review.push(`${venue.name ?? id} [${id}], ground of ${club.name}: no name or country, left out`);
        continue;
      }
      groundsByLeague.get(leagueId)?.add(id);
      const known = byQid.get(id);
      if (known) {
        known.attributes.clubs.push(club.name);
        continue;
      }
      const position = wd.coordinates(venue);
      if (!position) review.push(`${venue.name} [${id}]: no coordinates, kept`);
      byQid.set(id, {
        qid: id,
        name: venue.name,
        lat: position?.lat ?? null,
        lng: position?.lng ?? null,
        aliases: venue.aliases,
        attributes: { clubs: [club.name], capacity: plausibleCapacity(venue) },
        countries,
      });
    }
  }

  for (const [id, grounds] of groundsByLeague) {
    if (grounds.size < MIN_GROUNDS_PER_LEAGUE) {
      review.push(`${leagues[id]} [${id}]: only ${grounds.size} grounds found`);
    }
  }

  return {
    catalogueKey: "stadiums",
    entityTypeKey: "stadium",
    builtAt: new Date().toISOString(),
    entities: [...byQid.values()],
    review,
    expected: { min: 400, max: 900 },
  };
}
