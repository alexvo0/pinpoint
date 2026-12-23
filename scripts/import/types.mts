/** What a catalogue script produces. Only the loader knows about the database. */

export type EntityInput = {
  /**
   * Wikidata QID of this exact thing, or null. A country or World Heritage site with the same QID
   * is reused, so never put the QID of something nearby here.
   */
  qid: string | null;
  /** Own key of a thing that is not on Wikidata as itself. Without one, the QID is the natural key. */
  importKey?: string;
  /** Number of the World Heritage site that this thing is. The load stops if the site is missing. */
  whsRef?: string;
  name: string;
  lat: number | null;
  lng: number | null;
  aliases: string[];
  attributes: Record<string, unknown>;
  /**
   * Wikidata id of the race track where an event is held. A log of the event then also counts for the
   * track, and the country follows from the track. The load stops if the track is missing.
   */
  trackQid?: string;
  /** ISO 3166-1 alpha-2 codes. Each becomes a geographic edge. */
  countries: string[];
  /** Place in a ranked list. */
  rank?: number;
};

export type Credit = { attribution: string; licence: string | null; sourceUrl: string | null };

export type Bundle = {
  /** Key of an existing `catalogues` row. The loader never creates catalogues, entity types or themes. */
  catalogueKey: string;
  /** Key of an existing `entity_types` row, used for entities that are new. */
  entityTypeKey: string;
  builtAt: string;
  /** `entities.source` of entities with an import key. Defaults to `CURATED`. */
  source?: string;
  entities: EntityInput[];
  /** Dropped or doubtful rows, for a person to read. Never loaded. */
  review: string[];
  /** Defaults to Wikidata. */
  credit?: Credit;
  /**
   * Load things in places outside the country list, such as Hong Kong, without a country. Used for
   * lists where such things would be missed. Otherwise such things are left out.
   */
  keepWithoutCountry?: boolean;
  /** Everything on the list has nearly the same name, so similar names nearby are not reported as doubles. */
  similarNames?: boolean;
  /**
   * Keys of entities that an earlier load put on the list by mistake. They are excluded from it, and
   * stay as entities so that no log is lost.
   */
  takenOff?: string[];
  /** A count outside this range means a broken download, not new data. */
  expected: { min: number; max: number };
  /** Name of the migration that makes this list. The load waits for it, or skips the list in a dry run. */
  needsMigration?: string;
};

export type Builder = () => Promise<Bundle>;

/** Values of `entities.source`. */
export const WIKIDATA = "wikidata";
export const CURATED = "curated";
export const F1DB = "f1db";
export const REBRICKABLE = "rebrickable";
export const OVERTURE = "overture";
export const OURAIRPORTS = "ourairports";

export const WIKIDATA_CREDIT: Credit = {
  attribution: "Wikidata contributors",
  licence: "CC0 1.0",
  sourceUrl: "https://www.wikidata.org/",
};
