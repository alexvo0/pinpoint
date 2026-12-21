import { downloadF1Data, F1DB_CREDIT, type F1Data, type Row } from "../f1db.mts";
import { F1DB, type Bundle, type Container, type EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/** F1DB circuit id to the Wikidata id of that circuit, matched by hand. */
export const CIRCUIT_QIDS: Record<string, string> = {
  adelaide: "Q83234",
  aida: "Q173185",
  "ain-diab": "Q173217",
  aintree: "Q12221467",
  anderstorp: "Q172894",
  austin: "Q59626",
  avus: "Q155810",
  bahrain: "Q171332",
  baku: "Q17004958",
  "brands-hatch": "Q172880",
  bremgarten: "Q172895",
  buddh: "Q172906",
  "buenos-aires": "Q173116",
  bugatti: "Q928721",
  "caesars-palace": "Q786639",
  catalunya: "Q171404",
  "clermont-ferrand": "Q172879",
  detroit: "Q172887",
  dijon: "Q172888",
  donington: "Q173202",
  "east-london": "Q172865",
  estoril: "Q172890",
  fuji: "Q171399",
  hockenheimring: "Q152408",
  hungaroring: "Q171356",
  imola: "Q171313",
  indianapolis: "Q172732",
  interlagos: "Q171387",
  istanbul: "Q172743",
  jacarepagua: "Q171437",
  jarama: "Q172897",
  jeddah: "Q102141307",
  jerez: "Q172884",
  kyalami: "Q171667",
  "las-vegas": "Q113112116",
  "long-beach": "Q173889",
  lusail: "Q547535",
  madring: "Q126193406",
  "magny-cours": "Q172876",
  "marina-bay": "Q171390",
  melbourne: "Q171288",
  "mexico-city": "Q173099",
  miami: "Q106544792",
  monaco: "Q171400",
  monsanto: "Q174062",
  "mont-tremblant": "Q172873",
  montjuic: "Q172892",
  montreal: "Q172860",
  monza: "Q171417",
  mosport: "Q171570",
  mugello: "Q782455",
  nivelles: "Q172878",
  nurburgring: "Q152207",
  "paul-ricard": "Q171424",
  pedralbes: "Q172898",
  pescara: "Q172882",
  phoenix: "Q173368",
  portimao: "Q789427",
  porto: "Q172874",
  reims: "Q171574",
  riverside: "Q172871",
  rouen: "Q173138",
  sebring: "Q172883",
  sepang: "Q172738",
  shanghai: "Q171358",
  silverstone: "Q171402",
  sirius: "Q174004",
  "spa-francorchamps": "Q172851",
  spielberg: "Q171566",
  suzuka: "Q174170",
  valencia: "Q171406",
  "watkins-glen": "Q171449",
  "yas-marina": "Q172869",
  yeongam: "Q171385",
  zandvoort: "Q173083",
  zolder: "Q172868",
};

/** Raced on something that is more than a circuit: a district of Dallas and an air base. */
const NEARBY_QIDS: Record<string, string> = { dallas: "Q278452", zeltweg: "Q172864" };

/** F1DB puts these 2 to 12 km away from the track. Positions from Wikidata. */
const POSITION_CORRECTIONS: Record<string, { lat: number; lng: number }> = {
  bugatti: { lat: 47.95372, lng: 0.210779 },
  jeddah: { lat: 21.631944, lng: 39.104444 },
  "las-vegas": { lat: 36.110028, lng: -115.161806 },
};

/** F1DB keeps the old name for the races in Mexico, which were renamed in 2021. */
function grandPrixName(race: Row, grandPrix: Row): string {
  const renamed = race.grandPrixId === "mexico" && Number(race.year) >= 2021;
  return renamed ? "Mexico City Grand Prix" : grandPrix.fullName;
}

const circuitKey = (id: string) => `circuit/${id}`;
const seasonKey = (year: string) => `season/${year}`;

export async function buildCircuits(): Promise<Bundle> {
  return circuitsBundle(await downloadF1Data());
}

export function circuitsBundle(data: F1Data): Bundle {
  const review: string[] = [];
  const entities = circuitsWithRaces(data).map(({ circuit, position, country, years }): EntityInput => {
    const qid = CIRCUIT_QIDS[circuit.id] ?? null;
    if (!qid) review.push(`${circuit.fullName} [${circuit.id}]: no Wikidata id`);
    return {
      qid,
      importKey: circuitKey(circuit.id),
      name: circuit.fullName,
      ...position,
      aliases: [circuit.name, ...circuit.previousNames.split(";")].filter(
        (alias) => alias && alias !== circuit.fullName,
      ),
      attributes: {
        town: circuit.placeName,
        circuit_type: circuit.type.toLowerCase(),
        length_km: Number(circuit.length),
        first_year: Math.min(...years),
        last_year: Math.max(...years),
        ...(NEARBY_QIDS[circuit.id] ? { nearby_wikidata: NEARBY_QIDS[circuit.id] } : {}),
      },
      countries: [country],
    };
  });
  return {
    catalogueKey: "f1_circuits",
    entityTypeKey: "f1_circuit",
    builtAt: new Date().toISOString(),
    source: F1DB,
    entities,
    review,
    credit: F1DB_CREDIT,
    expected: { min: 78, max: 100 },
  };
}

function circuitsWithRaces(data: F1Data) {
  const codes = new Map(data.countries.map((country) => [country.id, country.alpha2Code]));
  const years = Map.groupBy(data.races, (race) => race.circuitId);
  return data.circuits
    .filter((circuit) => years.has(circuit.id))
    .map((circuit) => ({
      circuit,
      position: POSITION_CORRECTIONS[circuit.id] ?? {
        lat: Number(circuit.latitude),
        lng: Number(circuit.longitude),
      },
      country: codes.get(circuit.countryId) ?? "",
      years: (years.get(circuit.id) ?? []).map((race) => Number(race.year)),
    }));
}

/** A race as Wikidata knows it. */
export type WikidataRace = { race: string; season: string; name?: string; date?: string };

const FORMULA_1_SEASON = "Q1968";

async function findWikidataRaces(): Promise<WikidataRace[]> {
  const rows = await wd.sparql(`
    SELECT DISTINCT ?race ?season ?name ?date WHERE {
      ?season wdt:P3450|wdt:P31 wd:${FORMULA_1_SEASON} .
      ?race wdt:P3450|wdt:P361 ?season .
      OPTIONAL { ?race wdt:P585 ?date }
      OPTIONAL { ?race rdfs:label ?name . FILTER(LANG(?name) IN ("en", "mul")) }
    }`);
  return rows as WikidataRace[];
}

export async function buildGrandsPrix(): Promise<Bundle> {
  return grandsPrixBundle(await downloadF1Data(), await findWikidataRaces());
}

/** Every race that has been run is one entity, under its circuit and its season. */
export function grandsPrixBundle(data: F1Data, wikidataRaces: WikidataRace[]): Bundle {
  const review: string[] = [];
  const circuits = new Map(circuitsWithRaces(data).map((row) => [row.circuit.id, row]));
  const grandsPrix = new Map(data.grandsPrix.map((row) => [row.id, row]));
  const seasons = new Map<string, Container>();

  // Two races never share a day, so the date decides. Some dates on Wikidata are only a year or
  // are wrong, and there the name with the year in it does.
  const byDate = Map.groupBy(wikidataRaces, (row) => row.date?.slice(0, 10));
  const byName = Map.groupBy(wikidataRaces, (row) => row.name);
  const onlyOne = (rows: WikidataRace[] = []) =>
    new Set(rows.map((row) => row.race)).size === 1 ? rows[0] : undefined;

  const entities = data.races.map((race): EntityInput => {
    const grandPrix = grandsPrix.get(race.grandPrixId);
    const circuit = circuits.get(race.circuitId);
    if (!grandPrix || !circuit) throw new Error(`F1DB race ${race.id} has an unknown Grand Prix or circuit`);

    const eventName = grandPrixName(race, grandPrix);
    const name = `${race.year} ${eventName}`;
    const known = onlyOne(byDate.get(race.date)) ?? onlyOne(byName.get(name));
    if (!known) review.push(`${name} [${race.date}]: no Wikidata id`);

    const season = seasons.get(race.year);
    if (!season) {
      seasons.set(race.year, {
        key: seasonKey(race.year),
        qid: known?.season ?? null,
        name: `${race.year} Formula 1 season`,
        attributes: { year: Number(race.year) },
      });
    } else {
      season.qid ??= known?.season ?? null;
    }

    return {
      qid: known?.race ?? null,
      importKey: `race/${race.year}/${race.grandPrixId}`,
      name,
      ...circuit.position,
      aliases: [...new Set([race.officialName, `${race.year} ${grandPrix.fullName}`])].filter(
        (alias) => alias && alias !== name,
      ),
      attributes: { date: race.date, season: Number(race.year), round: Number(race.round), grand_prix: eventName },
      countries: [circuit.country],
      parents: [
        { key: circuitKey(race.circuitId), kind: "geographic" },
        { key: seasonKey(race.year), kind: "temporal" },
      ],
    };
  });

  return {
    catalogueKey: "f1_grands_prix",
    entityTypeKey: "f1_grand_prix",
    builtAt: new Date().toISOString(),
    source: F1DB,
    containers: { entityTypeKey: "f1_season", items: [...seasons.values()] },
    entities,
    review,
    credit: F1DB_CREDIT,
    expected: { min: 1172, max: 1500 },
  };
}
