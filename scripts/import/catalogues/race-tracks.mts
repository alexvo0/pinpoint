import { downloadF1Data, F1DB_CREDIT, type F1Data } from "../f1db.mts";
import { F1DB, type Bundle, type EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/**
 * Two lists of the same things: every race track, and those that have held a Formula 1 race. A log
 * is about the track. The series, the date and the stand are fields of the log, so any series fits
 * and no list of races is needed.
 */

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

/** Raced on something that is more than a track: a district of Dallas and an air base. */
const NEARBY_QIDS: Record<string, string> = { dallas: "Q278452", zeltweg: "Q172864" };

/** F1DB puts these 2 to 12 km away from the track. Positions from Wikidata. */
const POSITION_CORRECTIONS: Record<string, { lat: number; lng: number }> = {
  bugatti: { lat: 47.95372, lng: 0.210779 },
  jeddah: { lat: 21.631944, lng: 39.104444 },
  "las-vegas": { lat: 36.110028, lng: -115.161806 },
};

const F1_LIST = {
  catalogueKey: "f1_circuits",
  entityTypeKey: "race_track",
  source: F1DB,
  credit: F1DB_CREDIT,
  expected: { min: 78, max: 100 },
};
const ALL_LIST = {
  ...F1_LIST,
  catalogueKey: "race_tracks",
  // The country list may not have the Isle of Man or Taiwan, which do have well-known tracks.
  keepWithoutCountry: true,
  expected: { min: 900, max: 2000 },
};

export async function buildF1Circuits(): Promise<Bundle> {
  return f1CircuitsBundle(await downloadF1Data());
}

export function f1CircuitsBundle(data: F1Data): Bundle {
  const codes = new Map(data.countries.map((country) => [country.id, country.alpha2Code]));
  const racesByCircuit = Map.groupBy(data.races, (race) => race.circuitId);
  const review: string[] = [];
  const entities: EntityInput[] = [];

  for (const circuit of data.circuits) {
    const years = racesByCircuit.get(circuit.id)?.map((race) => Number(race.year));
    if (!years) continue;
    const qid = CIRCUIT_QIDS[circuit.id] ?? null;
    if (!qid) review.push(`${circuit.fullName} [${circuit.id}]: no Wikidata id`);
    const position = POSITION_CORRECTIONS[circuit.id] ?? {
      lat: Number(circuit.latitude),
      lng: Number(circuit.longitude),
    };
    entities.push({
      qid,
      ...(qid ? {} : { importKey: `circuit/${circuit.id}` }),
      name: circuit.fullName,
      ...position,
      aliases: [circuit.name, ...circuit.previousNames.split(";")].filter(
        (alias) => alias && alias !== circuit.fullName,
      ),
      attributes: {
        town: circuit.placeName,
        length_km: Number(circuit.length),
        f1_first_year: Math.min(...years),
        f1_last_year: Math.max(...years),
        ...(NEARBY_QIDS[circuit.id] ? { nearby_wikidata: NEARBY_QIDS[circuit.id] } : {}),
      },
      countries: [codes.get(circuit.countryId) ?? ""],
    });
  }
  return { ...F1_LIST, builtAt: new Date().toISOString(), entities, review };
}

/** Wikidata classes of tracks where cars or motorcycles race. Kart, motocross and drag strips are left out. */
const TRACK_CLASSES = ["Q2338524", "Q926439", "Q94196270"];
const LEFT_OUT_CLASSES = ["Q1232319", "Q137629607", "Q357121", "Q105360482", "Q113715571"];

/** Only tracks with a page on some Wikipedia. The rest are mostly private or unnamed practice tracks. */
const TRACKS_QUERY = `
SELECT DISTINCT ?track WHERE {
  VALUES ?class { ${TRACK_CLASSES.map((id) => `wd:${id}`).join(" ")} }
  ?track wdt:P31 ?class ; wikibase:sitelinks ?pages .
  FILTER(?pages > 0)
  MINUS {
    VALUES ?other { ${LEFT_OUT_CLASSES.map((id) => `wd:${id}`).join(" ")} }
    ?track wdt:P31 ?other .
  }
}`;

export async function buildRaceTracks(): Promise<Bundle> {
  const f1 = f1CircuitsBundle(await downloadF1Data());
  const ids = (await wd.sparql(TRACKS_QUERY)).map((row) => row.track);
  const f1Ids = f1.entities.flatMap((circuit) => circuit.qid ?? []);
  const tracks = await wd.fetchItems([...ids, ...f1Ids], ["P17", "P625", ...wd.END_PROPERTIES]);
  const codes = await wd.isoCodes([...tracks.values()].flatMap((track) => wd.values(track, "P17")));
  return raceTracksBundle(f1, tracks, codes);
}

/** Formula 1 circuits are taken over as they are, so that loading one list never undoes the other. */
export function raceTracksBundle(
  f1: Bundle,
  tracks: Map<string, wd.Item>,
  isoByCountry: Map<string, string>,
): Bundle {
  const review = [...f1.review];
  const entities = f1.entities.map((circuit): EntityInput => {
    const track = circuit.qid ? tracks.get(circuit.qid) : undefined;
    if (!track) return circuit;
    const names = [...circuit.aliases, track.name ?? "", ...track.aliases];
    return { ...circuit, aliases: [...new Set(names)].filter((name) => name && name !== circuit.name) };
  });

  const handled = new Set([...f1.entities.map((circuit) => circuit.qid), ...Object.values(NEARBY_QIDS)]);
  for (const track of tracks.values()) {
    if (handled.has(track.id)) continue;
    const countries = [
      ...new Set(wd.values(track, "P17").flatMap((country) => isoByCountry.get(country) ?? [])),
    ];
    if (!track.name || countries.length === 0) {
      review.push(`${track.name ?? track.id} [${track.id}]: no English name or no country, left out`);
      continue;
    }
    const position = wd.coordinates(track);
    if (!position) review.push(`${track.name} [${track.id}]: no coordinates, kept`);
    entities.push({
      qid: track.id,
      name: track.name,
      lat: position?.lat ?? null,
      lng: position?.lng ?? null,
      aliases: track.aliases,
      // Closed tracks stay, because people log races from years ago. They are not marked: Wikidata's
      // end date is often that of an old layout of a track still in use, such as the Sachsenring.
      attributes: {},
      countries,
    });
  }
  return { ...ALL_LIST, builtAt: new Date().toISOString(), entities, review };
}
