import type { CityInput } from "../mcdonalds-cities.mts";
import type { Credit } from "../types.mts";

/** One thing of a list that somebody still has to look at. */
export type WaitingThing = {
  /** `entities.source` and `entities.natural_key` that it gets. */
  source: string;
  key: string;
  /** Wikidata id of this exact thing. */
  qid: string | null;
  name: string;
  /** To read and search: "London, United Kingdom". */
  place: string;
  /** What the source calls it. Only needed when it stands in a group. */
  what?: string;
  lat: number | null;
  lng: number | null;
  /** ISO 3166-1 alpha-2 codes. */
  countries: string[];
  /** Wikidata id of its city. */
  city: string | null;
  aliases: string[];
  attributes: Record<string, unknown>;
  rank?: number;
  /** How well known it is, for a question of kind `score` and for the order: best known first. */
  score: number;
  /** Keys of the questions of kind `tag` that it falls under. */
  tags?: string[];
  /** Hosts what the list is about now and then, without being its home: not on the list, but whoever saw it there can add it. */
  hosts?: true;
  /** Key of the group it needs a look in. Without one it is on the list unless somebody takes it off. */
  group?: string;
};

/** Asked once for the whole list. */
export type Question =
  /** Only things with at least this score. */
  | { key: string; kind: "score"; label: string; options: number[]; start: number }
  /** Whether the things with this tag are on it. `such`: how the example reads in a sentence. */
  | { key: string; kind: "tag"; label: string; on: string; off: string; offShort?: string; start: "on" | "off"; things: string; such: string };

/** A reason to look. `on` is what keeping all of them is called, "Keep all" if left out. */
export type Group = { key: string; label: string; on?: string; start?: "on" | "off" };

/** What a list was checked on before it came in: the rules for content, at the top of "How Pinpoint's content is structured". */
export type ContentCheck = {
  /** Slug of the catalogue or list of ours it is part of. */ part_of: string | null;
  /** When it is part of nothing: "none" (nobody would log a bigger set), or the catalogue we would have to make ("Landmarks"). */ bigger: string | null;
  /** Wikidata id of the city that the whole list is about ("Top museums in Paris"): on top of Nearby there, never a part. */ city?: string;
  /** Known by its own name, so a part that always shows in Explore. */ famous: boolean;
  /** Who chose what is on it, with a link. Null: nobody, it is all there is of something. */ picked_by: string | null; picked_url: string | null;
  /** How often it changes and when we look again: "Every August, after the promotions". */ changes: string;
  /** Whether people can add what is missing. */ missing: boolean;
  /** A series that things belong to: what they say of it ("Monument"). */ said_as?: string;
  /** The months in which a new version comes out: [9]. */ renews?: number[];
  /** What happens with what leaves it: "shows" (at the bottom for who logged it, counts no more), "counts" (keeps counting for who had it, as with lost stars), or null when it only grows. */ leaves?: "shows" | "counts" | null;
  /** What something says that left a list with "counts": "Had a star". */ left_as?: string;
  /** Its name on the page of the bigger list, when that can be shorter ("Monuments"). */ short_name?: string;
};

export type WaitingFile = {
  /** The same in every later version of this list. */
  key: string;
  /** The year of this version, for a list with a new one each year: 2027. What is new says so, what left was on it until the year before. */ edition?: number;
  name: string;
  description?: string;
  /** Slug of a list that is live already and did not come in this way. */
  list?: string;
  /** Where it comes from, as people know it. */
  source: string;
  credit: Credit;
  builtAt: string;
  order?: string;
  /** What the score counts, "Wikipedia pages". */
  score?: string;
  /** An existing category, or everything about a new one, with the keys of category_fields() in the database. */
  category: { key: string } & Partial<{
    /** What it is called as a category: "Golf" for golf courses. Or the category it shows under. */ heading: string; shown_under: string; words: string;
    primitive: "place" | "work" | "product" | "event" | "person"; name: string; plural: string; icon: string; hue: string; logged: string; wishlisted: string;
    counted: string; repeatable: boolean; themes: string[]; details: { key: string; place: "first" | "button"; label?: string }[];
  }>;
  /** The category of the list, when its things don't say it: "rugby" for rugby stadiums. */ under?: string;
  /** A category that isn't there yet, for things of a kind we have ("Clubbing" for night clubs, which are venues). Can still be changed while the list waits. */
  newUnder?: { name: string; /** Key of its theme. */ theme: string; icon: string; hue: string };
  /** Nobody ticks this one off: it opens on what somebody logged, and the rest is found by searching. */ yoursFirst?: boolean;
  /** Holds the homes of a sport. Any other venue is added by who saw it there, for themselves only. */ takesHosts?: boolean;
  /** Anybody can add what is missing here ("Add a run"). */ takesMissing?: boolean;
  /** The word beside its count, one of TICK_WORDS, when its kind says another. */ tickWord?: string;
  /** What a log on it asks on top of its category, keys of log_field_defs. */ asks?: string[];
  /** Its own icon, when that of its category says something else: a bicycle for sportives, where Cycling has mountains. */ icon?: string;
  /** Its own colour, when no category gives it one. */ hue?: string;
  /** Slug of the bigger list of ours that this one stands inside. */ partOf?: string;
  /** Keys of its themes, when it has no category that says them. */ themes?: string[];
  /** What else people type to find it, with commas: "gran fondo". */ words?: string;
  /** Only a badge, for a small set across sports: not in Explore, and it grows without anybody following it. */ quiet?: boolean;
  /** Always shown in Explore. Only says something for a list inside another. */ famous?: boolean;
  /** Only a few things of a list that is live, put right by hand: the rest stays as it is, and a later import never undoes it. With `list`. */ fixes?: true;
  /** Needed for every new list, never for a catalogue. */ check?: ContentCheck;
  questions: Question[];
  groups: Group[];
  cities: CityInput[];
  things: WaitingThing[];
};
