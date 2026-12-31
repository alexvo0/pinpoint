/** The details of a thing, as entity_fields() gives them: name, place, countries, aliases, summary, category and a.<attribute>. */
export type FieldValue = string | number | boolean | null | (string | number | null | Record<string, unknown>)[] | Record<string, unknown>;
export type Fields = Record<string, FieldValue>;

/** hand: too much in one for a single box, so whoever reviews it makes the change by hand. */
export type FactKind = "text" | "number" | "list" | "hand";
export type Fact = { key: string; label: string; kind: FactKind };

/** Facts a category usually has, so an empty one can be filled in. Others show once a thing carries them. */
const FACTS: Record<string, [key: string, label: string, kind: FactKind][]> = {
  climb: [["height_m", "Height in metres", "number"], ["area", "Area", "text"], ["known_for", "Known for", "text"]],
  mountain: [["height_m", "Height in metres", "number"], ["area", "Area", "text"]],
  stadium: [["city", "Town", "text"], ["clubs", "Clubs that play here", "list"], ["capacity", "Seats", "number"]],
  race_track: [["town", "Town", "text"], ["length_km", "Length in km", "number"]],
  restaurant: [["michelin", "Michelin Guide", "text"], ["city", "City", "text"], ["address", "Address", "text"], ["website", "Website", "text"]],
  mcdonalds: [["brand", "Chain", "text"], ["city", "City", "text"], ["address", "Address", "text"], ["known", "Name people know", "text"]],
  festival: [["festival_type", "Sort of festival", "text"], ["town", "Town", "text"], ["music", "Music", "list"], ["usual_month", "Usual month", "text"], ["first_year", "First year", "number"]],
  event: [["town", "Town", "text"], ["venue", "Venue", "text"], ["usual_month", "Usual month", "text"], ["level", "Level (tennis)", "text"], ["distance", "Distance (runs)", "text"], ["km", "Kilometres (runs)", "number"]],
  rail_journey: [["journey_type", "Kind of journey", "text"], ["from", "From", "text"], ["to", "To", "text"], ["length_km", "Length in km", "number"], ["opened", "Opened", "number"]],
  station: [["lines", "Lines", "list"], ["zone", "Zone", "text"], ["opened", "Opened", "number"]],
  musical: [["writer", "Writer", "text"], ["first_year", "First year", "number"], ["venues", "Theatres", "hand"], ["awards", "Prizes", "hand"]],
  opera: [["composer", "Composer", "text"], ["first_year", "First year", "number"], ["venues", "Theatres", "hand"], ["awards", "Prizes", "hand"]],
  museum: [["city", "Town", "text"], ["area", "Area", "text"], ["museum_type", "Kind of museum", "text"], ["awards", "Prizes", "hand"]],
  play: [["writer", "Writer", "text"], ["first_year", "First year", "number"], ["venues", "Theatres", "hand"], ["awards", "Prizes", "hand"]],
  wonder: [["city", "Town", "text"], ["architect", "Architect", "text"], ["area", "Area", "text"], ["landmark_type", "What it is", "text"], ["awards", "Prizes", "hand"]],
  artist: [["genres", "Genres", "list"], ["awards", "Prizes", "hand"]],
  film: [["released", "Released", "text"], ["director", "Director", "text"], ["length_min", "Length in minutes", "number"], ["cast", "Cast", "list"], ["awards", "Prizes", "hand"]],
  book: [["author", "Author", "text"], ["year", "Year", "number"], ["awards", "Prizes", "hand"]],
  album: [["artist", "Artist", "text"], ["year", "Year", "number"], ["awards", "Prizes", "hand"]],
  board_game: [["designer", "Designer", "text"], ["year", "Year", "number"], ["awards", "Prizes", "hand"]],
  animal: [["latin_name", "Latin name", "text"], ["animal_groups", "Sort of animal", "list"]],
  car: [["make", "Make", "text"], ["generations", "Generations", "hand"]],
  lego_set: [["set_number", "Set number", "text"], ["group", "Series", "text"], ["year", "Year", "number"], ["pieces", "Pieces", "number"]],
  whs: [["category", "Cultural or natural", "text"], ["dateInscribed", "World Heritage since", "number"]],
  country: [["capital", "Capital", "text"], ["officialName", "Official name", "text"]],
};
Object.assign(FACTS, {
  ski_resort: [["ski_areas", "Ski areas", "list"]],
  airport: [["city", "City served", "text"], ["iata", "Airport code", "text"]],
  airline: [["iata", "Airline code", "text"]],
  food_chain: [["from", "From", "text"], ["serves", "Serves", "list"]],
  plane_type: [["maker", "Maker", "text"], ["versions", "Versions", "list"]],
  series: [["year", "First year", "number"], ["creator", "Creator", "text"], ["seasons", "Seasons", "number"], ["cast", "Cast", "list"]],
  video_game: [["year", "Year", "number"], ["make", "Maker", "text"], ["platforms", "Platforms", "list"]],
  pub: [["brand", "Chain", "text"], ["city", "City", "text"], ["address", "Address", "text"], ["website", "Website", "text"]],
  castle: [["city", "Town", "text"]],
  cathedral: [["city", "Town", "text"]],
  zoo: [["city", "Town", "text"]],
  theme_park: [["city", "Town", "text"]],
  karting_track: [["city", "Town", "text"], ["setting", "Indoor or outdoor", "text"], ["karts", "Karts", "text"], ["website", "Website", "text"]],
} satisfies typeof FACTS);
/** Every place can close (src/lib/closed.ts). Empty rows are offered to the back-end and to whoever suggests. */
export const CAN_CLOSE = ["stadium", "race_track", "restaurant", "mcdonalds", "pub", "festival", "museum", "theatre", "wonder", "musical", "rail_journey", "station", "airport", "airline", "karting_track", "food_chain"];
for (const key of CAN_CLOSE) FACTS[key] = [...(FACTS[key] ?? []), ["closed", "Closed since", "text"], ["reopens", "Reopens", "text"]];
FACTS.other = [["kind", "What it is", "text"], ["city", "City", "text"], ["address", "Address", "text"]];
const HIDDEN = new Set(["wikidata", "nearby_wikidata", "whs_refs", "approximate_position", "componentOf", "componentIdSource", "cca2", "cca3", "osm", "overture"].map((k) => `a.${k}`));

/** The facts to show for a thing: the usual ones of its category, then what else it carries as text or a number. `not`: those that make no sense for this one, left out while they are empty. */
export function factFields(type: string, fields: Fields, not: string[] = []): Fact[] {
  const usual = (FACTS[type] ?? []).filter(([k]) => !not.includes(k) || factText(fields[`a.${k}`])).map(([k, label, kind]): Fact => {
    const v = fields[`a.${k}`];
    // What it holds wins over what we expect, so an edit never turns one into the other.
    return { key: `a.${k}`, label, kind: typeof v === "number" ? "number" : typeof v === "string" && v ? "text" : kind };
  });
  const more = Object.keys(fields)
    .filter((k) => k.startsWith("a.") && !HIDDEN.has(k) && !usual.some((u) => u.key === k) && ["string", "number"].includes(typeof fields[k]))
    .sort()
    .map((k): Fact => ({ key: k, label: k.slice(2).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), kind: typeof fields[k] === "number" ? "number" : "text" }));
  return [...usual, ...more];
}

/** A fact as text: a list with commas, and of anything bigger only the names. */
export function factText(v: FieldValue | undefined): string {
  if (v == null) return "";
  if (!Array.isArray(v)) return typeof v === "object" ? "" : String(v);
  return v.map((x) => (x && typeof x === "object" ? [x.name, x.year ?? x.from].filter(Boolean).join(" ") : x)).filter((x) => x != null && x !== "").join(", ");
}
/** Text back to a fact. Empty clears it; undefined means it is not a number where there should be one. */
export function factValue(kind: FactKind, text: string): FieldValue | undefined {
  const t = text.trim();
  if (!t) return null;
  if (kind === "list") return t.split(",").map((x) => x.trim()).filter(Boolean);
  if (kind !== "number") return t;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

const DETAILS: Record<string, string> = {
  name: "The name", aliases: "Other names", countries: "The country", place: "The place on the map",
  category: "The category", summary: "The line about it", photo: "The photo",
};
/** What a detail is called, for the one who suggests it and the one who reviews it. */
export const detailLabel = (key: string, type: string | null) =>
  DETAILS[key] ?? factFields(type ?? "", { [key]: "" }).find((f) => f.key === key)?.label ?? "A fact";

/** The app relies on these, so things in them keep their category (the database refuses it too). */
export const FIXED_CATEGORIES = ["continent", "country", "territory", "state", "whs", "whs_component"];

/** "45.055, 6.03" to numbers; null when it is empty, undefined when it is not a place. */
export function parsePlace(text: string): [number, number] | null | undefined {
  if (!text.trim()) return null;
  const m = text.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!m) return undefined;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : undefined;
}
export const placeText = (v: FieldValue | undefined) => (Array.isArray(v) && v[0] != null ? `${v[0]}, ${v[1]}` : "");
