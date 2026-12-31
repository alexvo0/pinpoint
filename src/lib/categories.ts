import { chainOf } from "./missing-words.ts";
import { sportOf } from "./runs.ts";

// Category (entity_types.key) to its colour family and icon. Colours come from the guidelines' tokens.
export type Hue =
  | "cycling" | "lego" | "burger" | "cars" | "travel" | "nature" | "motor"
  | "football" | "food" | "music" | "film" | "book" | "art" | "any";

export type IconName =
  | "Globe" | "Bank" | "Mountains" | "Tree" | "FlagCheckered" | "SoccerBall" | "ForkKnife"
  | "Hamburger" | "Car" | "Cube" | "MaskHappy" | "FilmSlate" | "BookOpen" | "MusicNotes"
  | "Train" | "Buildings" | "Trophy" | "MapPin"
  | "Shapes" | "Wine" | "Coffee" | "Bed" | "PersonSimpleHike" | "PersonSimpleRun" | "Bird" | "PersonSimpleTaiChi" | "Waves" | "GameController" | "Television"
  | "MicrophoneStage" | "PaintBrush" | "AirplaneTilt" | "Boat" | "Bicycle" | "Barbell" | "Flower" | "PawPrint" | "Guitar" | "Medal"
  | "BeerStein" | "Martini" | "IceCream" | "Pizza" | "Tent" | "Lighthouse" | "Bridge" | "CastleTurret" | "Church" | "Footprints" | "Camera" | "DiceFive" | "Dog" | "Fish" | "Star" | "Heart"
  | "Golf" | "PersonSimpleSki" | "TennisBall" | "Horse" | "Cricket" | "Football" | "Basketball" | "Baseball" | "Hockey" | "SteeringWheel" | "PersonSimpleBike" | "PersonSimpleSwim" | "Stadium";

/** Name, plural, icon, colour and the word beside a count of a category as set in the back-end (/admin/categories). Empty ones fall back to MAP. */
export type CategoryRow = { key: string; name: string; plural: string | null; icon: string | null; hue: string | null; counted: string | null;
  /** What it is called as a category: "Golf" for golf courses. */ heading?: string | null; /** things: never a category by itself (a venue). lists: no thing is one (Rugby). */ used_for?: "both" | "lists" | "things" };
type Look = { hue: Hue; icon: IconName; label: string };

// What the app falls back to, and the icon and colour of the categories it started with.
const MAP: Record<string, Look> = {
  country: { hue: "travel", icon: "Globe", label: "Country" },
  territory: { hue: "travel", icon: "Globe", label: "Territory" },
  state: { hue: "travel", icon: "Globe", label: "State" },
  capital: { hue: "travel", icon: "Buildings", label: "Capital" },
  city: { hue: "travel", icon: "Buildings", label: "City" },
  whs: { hue: "travel", icon: "Bank", label: "World Heritage Site" },
  whs_component: { hue: "travel", icon: "Bank", label: "World Heritage Site part" },
  wonder: { hue: "travel", icon: "Bank", label: "Landmark" },
  national_park: { hue: "nature", icon: "Tree", label: "National park" },
  ski_resort: { hue: "travel", icon: "PersonSimpleSki", label: "Ski resort" },
  climb: { hue: "cycling", icon: "Mountains", label: "Climb" },
  race_track: { hue: "motor", icon: "FlagCheckered", label: "Race track" },
  stadium: { hue: "football", icon: "Stadium", label: "Venue" },
  restaurant: { hue: "food", icon: "ForkKnife", label: "Restaurant" },
  mcdonalds: { hue: "burger", icon: "Hamburger", label: "Chain restaurant" },
  food_chain: { hue: "burger", icon: "Hamburger", label: "Food chain" },
  car: { hue: "cars", icon: "Car", label: "Car model" },
  lego_set: { hue: "lego", icon: "Cube", label: "LEGO set" },
  musical: { hue: "music", icon: "MaskHappy", label: "Musical" },
  festival: { hue: "music", icon: "MusicNotes", label: "Festival" },
  artist: { hue: "music", icon: "MicrophoneStage", label: "Artist" },
  film: { hue: "film", icon: "FilmSlate", label: "Film" },
  book: { hue: "book", icon: "BookOpen", label: "Book" },
  museum: { hue: "art", icon: "Bank", label: "Museum" },
  rail_journey: { hue: "cycling", icon: "Train", label: "Railway" },
  station: { hue: "cycling", icon: "Train", label: "Station" },
  event: { hue: "any", icon: "Trophy", label: "Event" },
  transport: { hue: "cycling", icon: "Train", label: "Trains" },
  flying: { hue: "cycling", icon: "AirplaneTilt", label: "Flying" },
  airport: { hue: "cycling", icon: "AirplaneTilt", label: "Airport" },
  airline: { hue: "cycling", icon: "AirplaneTilt", label: "Airline" },
  plane_type: { hue: "cycling", icon: "AirplaneTilt", label: "Plane type" },
  karting_track: { hue: "motor", icon: "FlagCheckered", label: "Karting track" },
};

export const HUES: Hue[] = ["travel", "nature", "cycling", "lego", "burger", "food", "motor", "film", "music", "book", "football", "cars", "art", "any"];
export const ICON_NAMES: IconName[] = [
  "Globe", "Buildings", "Bank", "MapPin", "Mountains", "Tree", "Flower", "Waves", "PawPrint", "PersonSimpleHike", "PersonSimpleRun", "Bird", "PersonSimpleTaiChi", "Bicycle", "Barbell",
  "Golf", "PersonSimpleSki", "TennisBall", "Horse", "Cricket", "Football", "Basketball", "Baseball", "Hockey", "SteeringWheel", "PersonSimpleBike", "PersonSimpleSwim",
  "FlagCheckered", "Stadium", "SoccerBall", "Trophy", "Medal", "Car", "Train", "AirplaneTilt", "Boat", "Bed", "ForkKnife", "Hamburger", "Wine", "Coffee",
  "FilmSlate", "Television", "BookOpen", "MusicNotes", "MicrophoneStage", "Guitar", "MaskHappy", "PaintBrush", "GameController", "Cube", "Shapes",
  "BeerStein", "Martini", "IceCream", "Pizza", "Tent", "Lighthouse", "Bridge", "CastleTurret", "Church", "Footprints", "Camera", "DiceFive", "Dog", "Fish", "Star", "Heart",
];

// The rows are the same for everybody, so one copy per server or browser is enough. It is filled before anything
// draws: on the server by createClient(), for client components by <CategoryRows> in the root layout.
let live = new Map<string, CategoryRow>();
export function setCategories(rows: CategoryRow[]) {
  if (rows.length) live = new Map(rows.map((r) => [r.key, r]));
}

export function category(key: string | null | undefined): Look {
  const known = key ? MAP[key] : undefined, row = key ? live.get(key) : undefined;
  return {
    hue: HUES.find((h) => h === row?.hue) ?? known?.hue ?? "any",
    icon: ICON_NAMES.find((i) => i === row?.icon) ?? known?.icon ?? "MapPin",
    label: row?.name ?? known?.label ?? "Thing",
  };
}

/** Icon and colour a maker picked for a list. Empty: those of its category. */
export type ListLook = { icon: string | null; hue: string | null };
export function listLook(key: string | null | undefined, own?: ListLook | null): Look {
  const c = category(key);
  return { ...c, hue: HUES.find((h) => h === own?.hue) ?? c.hue, icon: ICON_NAMES.find((i) => i === own?.icon) ?? c.icon };
}

export const hueVars = (hue: Hue) => ({
  tint: `var(--${hue}-tint)`,
  mid: `var(--${hue}-mid)`,
  deep: `var(--${hue}-deep)`,
});

const PLURAL: Record<string, string> = {
  country: "countries", territory: "territories", state: "states", continent: "continents", city: "cities", capital: "capitals", whs: "World Heritage Sites", whs_component: "parts",
  wonder: "landmarks", national_park: "national parks", climb: "climbs", ski_resort: "ski resorts", race_track: "race tracks", stadium: "venues",
  restaurant: "restaurants", mcdonalds: "restaurants", food_chain: "food chains", car: "car models", lego_set: "sets", musical: "musicals",
  festival: "festivals", artist: "artists", film: "films", book: "books", museum: "museums", rail_journey: "railways", station: "stations", event: "events",
};
export const plural = (key: string | null | undefined, n: number) =>
  n === 1 ? category(key).label.toLowerCase() : (key && (live.get(key)?.plural || PLURAL[key])) || "things";

/** A category is what somebody says they are into, a kind is what they tick: "Golf" for golf courses. Used wherever people choose. */
export const headingOf = (key: string): string => {
  const row = live.get(key), name = row?.heading || plural(key, 2);
  return name === "things" ? category(key).label : name.charAt(0).toUpperCase() + name.slice(1);
};
/** What our categories are called, to find one in the name of a list. */
export const categoryNames = (): [key: string, names: string[]][] => [...live.values()].filter((r) => r.key !== "other" && r.key !== "event" && r.used_for !== "lists")
  .map((r) => [r.key, [r.name, r.plural ?? "", r.heading ?? "", `${r.name}s`]]);

/** The category a list stands under, or null: a stadium or an event says nothing about what somebody is into. */
export const asCategory = (key: string | null | undefined): string | null =>
  key && (live.get(key)?.used_for ?? (key === "stadium" || key === "event" || key === "other" ? "things" : "both")) !== "things" ? key : null;

/** "Search all 202,000": what a catalogue finds by name. In whole thousands, because it changes every month. */
export const searchNames = (names: number): string =>
  `Search all ${(names >= 10_000 ? Math.floor(names / 1000) * 1000 : names).toLocaleString("en")}`;

/** "Artists": what a catalogue is called in the back-end. People follow it by its own name, Concerts. */
export const catalogueName = (key: string | null | undefined, name: string): string => { if (!key || !live.get(key)?.heading) return name; const t = plural(key, 2); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Rugby holds lists and no thing is one. */
export const onlyLists = (key: string | null | undefined): boolean => !!key && live.get(key)?.used_for === "lists";

// What a tick means, as the word beside a count: "7 of 1,132 visited". Not in here: a place is visited, the rest is done.
const COUNTED: Record<string, string> = {
  climb: "climbed", car: "driven", lego_set: "owned", musical: "seen", artist: "seen", film: "seen", book: "read",
  rail_journey: "ridden", other: "done", airline: "flown", plane_type: "flown", karting_track: "driven", food_chain: "tried",
};
/** `own`: the word of the list itself, or what somebody tracks on it. Without one the category says it. */
export const countWord = (key: string | null | undefined, own?: string | null) =>
  own || (key && (live.get(key)?.counted || COUNTED[key] || (MAP[key] || key === "continent" ? "visited" : null))) || "done";

/** Lists with one sort of a wider kind: you add a volcano there, not "a landmark". By the name in the address, which stays when somebody renames the list. */
const ONE_SORT: Record<string, [kind: string, one: string]> = {
  volcanoes: ["wonder", "a volcano"], waterfalls: ["wonder", "a waterfall"], lighthouses: ["wonder", "a lighthouse"], "night-clubs": ["stadium", "a night club"],
};
/** What the button on a list of your own adds: "a car", "an airport". You add a concert, not an artist. */
export function addWord(key: string | null, /** A list of races, whose things are events: of which sport. */ sport?: string | null, /** The name in its address: some lists hold one sort of a kind. */ list?: string): string {
  if (sport) return sportOf(sport).one;
  if (list && ONE_SORT[list]?.[0] === key) return ONE_SORT[list][1];
  const chain = chainOf(key, list);
  if (chain) return chain.one;
  const own: Record<string, string> = { artist: "a concert", car: "a car", animal: "an animal" };
  const label = category(key).label.toLowerCase();
  return own[key ?? ""] ?? `${/^[aeiou]/.test(label) ? "an" : "a"} ${label}`;
}
