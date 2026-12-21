/** What a catalogue script produces. Only the loader knows about the database. */

export type EntityInput = {
  /**
   * Wikidata QID of this exact thing, or null. A country or World Heritage site with the same QID
   * is reused, so never put the QID of something nearby here.
   */
  qid: string | null;
  /** Own key of a thing whose source is not Wikidata. Without one, the QID is the natural key. */
  importKey?: string;
  /**
   * Things from the same source that this is part of, such as the circuit and season of a race. They
   * must be in the database already or be in the bundle's `containers`. A geographic parent takes
   * the place of the country edge, since the country then follows from the parent.
   */
  parents?: { key: string; kind: "geographic" | "temporal" }[];
  /** Number of the World Heritage site that this thing is. The load stops if the site is missing. */
  whsRef?: string;
  name: string;
  lat: number | null;
  lng: number | null;
  aliases: string[];
  attributes: Record<string, unknown>;
  /** ISO 3166-1 alpha-2 codes. Each becomes a geographic edge. */
  countries: string[];
  /** Place in a ranked list. */
  rank?: number;
};

export type Credit = { attribution: string; licence: string | null; sourceUrl: string | null };

/** Something that list entries are part of, but that is not on the list itself. */
export type Container = { key: string; qid: string | null; name: string; attributes: Record<string, unknown> };

export type Bundle = {
  /** Key of an existing `catalogues` row. The loader never creates catalogues, entity types or topics. */
  catalogueKey: string;
  /** Key of an existing `entity_types` row, used for entities that are new. */
  entityTypeKey: string;
  builtAt: string;
  /** `entities.source` of entities with an import key. Defaults to `CURATED`. */
  source?: string;
  /** Loaded before the entities, with their own existing entity type. */
  containers?: { entityTypeKey: string; items: Container[] };
  entities: EntityInput[];
  /** Dropped or doubtful rows, for a person to read. Never loaded. */
  review: string[];
  /** Defaults to Wikidata. */
  credit?: Credit;
  /**
   * Load things in places outside the country list, such as Hong Kong, without a country. Used for
   * hand-picked lists, which must stay complete. Otherwise such things are left out.
   */
  keepWithoutCountry?: boolean;
  /** A count outside this range means a broken download, not new data. */
  expected: { min: number; max: number };
};

export type Builder = () => Promise<Bundle>;

/** Values of `entities.source`. */
export const WIKIDATA = "wikidata";
export const CURATED = "curated";
export const F1DB = "f1db";

export const WIKIDATA_CREDIT: Credit = {
  attribution: "Wikidata contributors",
  licence: "CC0 1.0",
  sourceUrl: "https://www.wikidata.org/",
};
