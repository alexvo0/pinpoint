/** What a catalogue script produces. Only the loader knows about the database. */

export type EntityInput = {
  /** Wikidata QID. It is the natural key, and also how a thing already loaded from another source is found. */
  qid: string;
  name: string;
  lat: number | null;
  lng: number | null;
  aliases: string[];
  attributes: Record<string, unknown>;
  /** ISO 3166-1 alpha-2 codes. Each becomes a geographic edge. */
  countries: string[];
};

export type Bundle = {
  /** Key of an existing `catalogues` row. The loader never creates catalogues, entity types or topics. */
  catalogueKey: string;
  /** Key of an existing `entity_types` row, used for entities that are new. */
  entityTypeKey: string;
  builtAt: string;
  entities: EntityInput[];
  /** Dropped or doubtful rows, for a person to read. Never loaded. */
  review: string[];
  /** A count outside this range means a broken download, not new data. */
  expected: { min: number; max: number };
};

export type Builder = () => Promise<Bundle>;

/** Every catalogue here comes from Wikidata, which is CC0. */
export const SOURCE = "wikidata";
export const LICENCE = {
  attribution: "Wikidata contributors",
  licence: "CC0 1.0",
  sourceUrl: "https://www.wikidata.org/",
};
