// Category (entity_types.key) to its colour family and icon. Colours come from the guidelines' tokens.
export type Hue =
  | "cycling" | "lego" | "burger" | "cars" | "travel" | "nature" | "motor"
  | "football" | "food" | "music" | "film" | "book" | "art" | "any";

export type IconName =
  | "Globe" | "Bank" | "Mountains" | "Tree" | "FlagCheckered" | "SoccerBall" | "ForkKnife"
  | "Hamburger" | "Car" | "Cube" | "MaskHappy" | "FilmSlate" | "BookOpen" | "MusicNotes"
  | "Train" | "Buildings" | "Trophy" | "MapPin";

const MAP: Record<string, { hue: Hue; icon: IconName; label: string }> = {
  country: { hue: "travel", icon: "Globe", label: "Country" },
  territory: { hue: "travel", icon: "Globe", label: "Territory" },
  capital: { hue: "travel", icon: "Buildings", label: "Capital" },
  city: { hue: "travel", icon: "Buildings", label: "Town" },
  whs: { hue: "travel", icon: "Bank", label: "World Heritage Site" },
  whs_component: { hue: "travel", icon: "Bank", label: "World Heritage Site part" },
  wonder: { hue: "travel", icon: "Bank", label: "Wonder" },
  national_park: { hue: "nature", icon: "Tree", label: "National park" },
  climb: { hue: "cycling", icon: "Mountains", label: "Climb" },
  race_track: { hue: "motor", icon: "FlagCheckered", label: "Race track" },
  stadium: { hue: "football", icon: "SoccerBall", label: "Stadium" },
  restaurant: { hue: "food", icon: "ForkKnife", label: "Restaurant" },
  mcdonalds: { hue: "burger", icon: "Hamburger", label: "McDonald's" },
  car: { hue: "cars", icon: "Car", label: "Car model" },
  lego_set: { hue: "lego", icon: "Cube", label: "LEGO set" },
  musical: { hue: "music", icon: "MaskHappy", label: "Musical" },
  festival: { hue: "music", icon: "MusicNotes", label: "Festival" },
  film: { hue: "film", icon: "FilmSlate", label: "Film" },
  book: { hue: "book", icon: "BookOpen", label: "Book" },
  museum: { hue: "art", icon: "Bank", label: "Museum" },
  rail_journey: { hue: "travel", icon: "Train", label: "Rail journey" },
  event: { hue: "any", icon: "Trophy", label: "Event" },
};

export function category(key: string | null | undefined) {
  return (key && MAP[key]) || { hue: "any" as Hue, icon: "MapPin" as IconName, label: "Thing" };
}

export const hueVars = (hue: Hue) => ({
  tint: `var(--${hue}-tint)`,
  mid: `var(--${hue}-mid)`,
  deep: `var(--${hue}-deep)`,
});

const PLURAL: Record<string, string> = {
  country: "countries", territory: "territories", continent: "continents", city: "cities", capital: "capitals", whs: "World Heritage Sites", whs_component: "parts",
  wonder: "wonders", national_park: "national parks", climb: "climbs", race_track: "race tracks", stadium: "stadiums",
  restaurant: "restaurants", mcdonalds: "restaurants", car: "car models", lego_set: "sets", musical: "musicals",
  festival: "festivals", film: "films", book: "books", museum: "museums", rail_journey: "journeys", event: "events",
};
export const plural = (key: string | null | undefined, n: number) =>
  n === 1 ? category(key).label.toLowerCase() : (key && PLURAL[key]) || "things";
