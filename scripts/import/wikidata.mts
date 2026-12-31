/**
 * Wikidata access through its query service. Items are read claim by claim, with ranks and end
 * dates, so that current values can be told from old ones.
 */
const SPARQL_URL = "https://query.wikidata.org/sparql";
const USER_AGENT = "catalogue-import/1.0 (Node.js)";
const ITEMS_PER_QUERY = 250;
const MAX_ATTEMPTS = 4;
const MIN_PAUSE_MS = 500;

export type Claim = { value: string; preferred: boolean };

export type Item = {
  id: string;
  name: string | null;
  aliases: string[];
  /** Claims that hold today: not deprecated and without an end date. */
  claims: Record<string, Claim[]>;
};

type Row = Record<string, string>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs a query and returns each row as plain strings, with entity URLs cut down to their ids.
 * The service allows about a minute of query time per minute, so each query is followed by a
 * pause as long as the query took.
 */
export async function sparql(query: string): Promise<Row[]> {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const outcome = await runQuery(query);
    if ("rows" in outcome) {
      await sleep(Math.max(MIN_PAUSE_MS, Date.now() - started));
      return outcome.rows;
    }
    if (!outcome.retryable || attempt === MAX_ATTEMPTS) throw new Error(outcome.problem);
    const waitMs = outcome.waitMs ?? 2 ** attempt * 1000;
    console.error(`${outcome.problem.split("\n")[0]}. Trying again in ${waitMs / 1000}s`);
    await sleep(waitMs);
  }
}

type Outcome = { rows: Row[] } | { problem: string; retryable: boolean; waitMs?: number };

async function runQuery(query: string): Promise<Outcome> {
  try {
    const res = await fetch(SPARQL_URL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ query }).toString(),
      signal: AbortSignal.timeout(90_000),
    });
    const body = await res.text();
    if (!res.ok) {
      const retryAfter = Number(res.headers.get("retry-after"));
      return {
        problem: `Wikidata answered ${res.status}: ${body.slice(0, 300)}`,
        retryable: res.status === 429 || res.status >= 500,
        waitMs: retryAfter > 0 ? retryAfter * 1000 : undefined,
      };
    }
    const json = JSON.parse(body) as { results: { bindings: Record<string, { value: string }>[] } };
    return {
      rows: json.results.bindings.map((binding) =>
        Object.fromEntries(
          Object.entries(binding).map(([key, { value }]) => [
            key,
            value.replace("http://www.wikidata.org/entity/", ""),
          ]),
        ),
      ),
    };
  } catch (error) {
    // Dropped connections, timeouts and answers cut off halfway.
    return { problem: `Wikidata request failed: ${String(error)}`, retryable: true };
  }
}

/** Reads English names, aliases and the given properties of each item. */
export async function fetchItems(ids: Iterable<string>, properties: string[]): Promise<Map<string, Item>> {
  const unique = [...new Set(ids)];
  const items = new Map<string, Item>();
  for (let i = 0; i < unique.length; i += ITEMS_PER_QUERY) {
    const values = unique.slice(i, i + ITEMS_PER_QUERY).map((id) => `wd:${id}`).join(" ");
    const texts = await sparql(`
      SELECT ?item ?kind ?text (LANG(?text) AS ?lang) WHERE {
        VALUES ?item { ${values} }
        VALUES (?predicate ?kind) { (rdfs:label "label") (skos:altLabel "alias") }
        ?item ?predicate ?text .
        FILTER(LANG(?text) IN ("en", "mul"))
      }`);
    const claims = await sparql(`
      SELECT ?item ?property ?value ?rank ?ended WHERE {
        VALUES ?item { ${values} }
        VALUES (?property ?toStatement ?toValue) {
          ${properties.map((p) => `("${p}" p:${p} ps:${p})`).join(" ")}
        }
        ?item ?toStatement ?statement .
        ?statement ?toValue ?value ; wikibase:rank ?rank .
        BIND(EXISTS { ?statement pq:P582 ?end } AS ?ended)
      }`);
    for (const item of toItems(texts, claims)) items.set(item.id, item);
  }
  return items;
}

/** Puts the rows of both queries together. Exported for tests. */
export function toItems(texts: Row[], claims: Row[]): Item[] {
  const items = new Map<string, Item>();
  const itemFor = (id: string) => {
    let item = items.get(id);
    if (!item) items.set(id, (item = { id, name: null, aliases: [], claims: {} }));
    return item;
  };

  // "mul" is Wikidata's language-neutral name; English wins where both exist.
  const englishFirst = texts.toSorted((a, b) => Number(b.lang === "en") - Number(a.lang === "en"));
  for (const { item: id, kind, text } of englishFirst) {
    const item = itemFor(id);
    if (!/\p{Script=Latin}/u.test(text)) continue;
    if (kind === "label" && item.name === null) item.name = text;
    else item.aliases.push(text);
  }
  for (const item of items.values()) {
    const seen = new Set([item.name?.toLowerCase()]);
    item.aliases = item.aliases.filter((alias) => {
      const lower = alias.toLowerCase();
      return !seen.has(lower) && seen.add(lower);
    });
  }

  for (const row of claims) {
    const item = itemFor(row.item);
    if (row.rank.endsWith("#DeprecatedRank") || row.ended === "true") continue;
    (item.claims[row.property] ??= []).push({
      value: row.value,
      preferred: row.rank.endsWith("#PreferredRank"),
    });
  }
  return [...items.values()];
}

/** Current values of a property: only the preferred ones where any are marked so. */
export function values(item: Item, property: string): string[] {
  const claims = item.claims[property] ?? [];
  const preferred = claims.filter((c) => c.preferred);
  return [...new Set((preferred.length > 0 ? preferred : claims).map((c) => c.value))];
}

export function maxNumber(item: Item, property: string): number | null {
  const numbers = values(item, property).map(Number).filter(Number.isFinite);
  return numbers.length > 0 ? Math.max(...numbers) : null;
}

/** Wikidata writes points as "Point(longitude latitude)". */
export function coordinates(item: Item): { lat: number; lng: number } | null {
  const match = /^Point\((\S+) (\S+)\)$/.exec(values(item, "P625")[0] ?? "");
  if (!match) return null;
  const round = (text: string) => Math.round(Number(text) * 1e6) / 1e6;
  return { lat: round(match[2]), lng: round(match[1]) };
}

/** Properties that say the thing itself is over: dissolved or closed. */
export const END_PROPERTIES = ["P576", "P3999"];

/**
 * In use today, whatever Wikidata's end date says: it marks a rebuilt stadium's old stands, a change
 * of part of a park, or the end of the ancient city that a park protects.
 */
const NOT_ENDED = new Set([
  "Q491005", // Virgin Islands National Park
  "Q740138", // Tel Hazor
  "Q991407", // Estadio El Teniente
  "Q683245", // Estadio Bicentenario de La Florida
  "Q5400398", // Estadio Nicolás Chahuán Nazar
  "Q1565485", // Stadion Widzewa
]);

export function hasEnded(item: Item): boolean {
  if (NOT_ENDED.has(item.id)) return false;
  return END_PROPERTIES.some((property) => (item.claims[property] ?? []).length > 0);
}

/** Wikidata puts "NL" on the Kingdom of the Netherlands, but places there point at the Netherlands. */
const CODES_NOT_ON_WIKIDATA = { Q55: "NL" };

/** Maps country items to ISO codes. Former states and items without a code are left out. */
export async function isoCodes(countryIds: Iterable<string>): Promise<Map<string, string>> {
  // "Unknown" is an answer at Wikidata too, and no item.
  const countries = await fetchItems([...countryIds].filter((id) => /^Q\d+$/.test(id)), ["P297", ...END_PROPERTIES]);
  const codes = new Map<string, string>(Object.entries(CODES_NOT_ON_WIKIDATA));
  for (const country of countries.values()) {
    const code = values(country, "P297")[0];
    if (code && !hasEnded(country)) codes.set(country.id, code);
  }
  return codes;
}
