import { priceText } from "./currency.ts";
import { ratingText, type OutOf } from "./rating.ts";

/** What my_list_facts() finds among the things you ticked on a list. */
export type ThingRef = { id: string; name: string; slug: string; type: string; street: string | null; city: string | null };
type Group = { n: number; top: string; most: number };
type Num = { n: number; sum: number; max: number; max_ref: ThingRef; min: number; min_ref: ThingRef };
export type RawFacts = {
  done: number;
  places: Partial<Record<"continent" | "country" | "city", Group>>;
  /** b: the other of the two furthest apart. Empty when it is measured from the home city somebody filled in. */
  far: { km: number; a: ThingRef; b: ThingRef | null } | null;
  nums: Partial<Record<"capacity" | "height_m" | "length_km" | "pieces" | "first_year" | "year" | "dateInscribed", Num>>;
  groups: Partial<Record<"make" | "author", Group>>;
  decade: { from: number; most: number } | null;
  first: { year: number; ref: ThingRef } | null;
  /** How many things have a date. */ dated: number;
  best_year: { year: number; n: number } | null;
  visits: { n: number; ref: ThingRef } | null;
  rated: { rating: number; n: number; ref: ThingRef } | null;
  /** Your highest price, for yourself only. eur: the same in euros, when there is a rate. */
  price?: { amount: number; currency: string; eur: number | null; ref: ThingRef } | null;
};

/** One fact: "105,000", "most seats", "Camp Nou". `thing` opens when you tap it. */
export type Fact = { key: string; value: string; label: string; /** A word or two for the card on a list: what it is about stands only in the pop-up. */ short: string; note: string | null; thing: ThingRef | null; /** Says where you live or what you paid: never on a profile. */ own?: boolean; /** Opens on a tap when it is about no thing. */ href?: string };
/** One fact on a profile, with the list it is about. */
export type PinnedFact = Fact & { list: { id: string; name: string; slug: string; categoryKey: string | null; look: { icon: string | null; hue: string | null } } };

const num = (n: number) => n.toLocaleString("en");
/** Places are points on a map, so a distance is only good to about ten kilometres. */
const km = (n: number) => `${num(n >= 100 ? Math.round(n / 10) * 10 : Math.round(n))} km`;

/** Where the label is too long for a third of a phone, or says nothing without its note. */
const SHORT: Record<string, string> = { city: "in one city", make: "of one make", author: "by one author", decade: "top decade", inscribed: "earliest", best_year: "in one year", price: "priciest", ridden: "ridden", pieces: "pieces" };

/** Which facts come first, per category. Anything else that has an answer follows after these. */
const FIRST: Record<string, string[]> = {
  stadium: ["countries", "capacity", "far"],
  climb: ["height", "countries", "far"],
  lego_set: ["pieces", "biggest", "oldest_set"],
  rail_journey: ["ridden", "longest", "countries"],
  book: ["rated", "author", "decade"],
  film: ["rated", "decade", "first"],
  musical: ["rated", "first_year", "first"],
  opera: ["rated", "first_year", "first"],
  car: ["makes", "make", "visits"],
  country: ["continents", "far", "best_year"],
  whs: ["countries", "far", "inscribed"],
};
const REST = ["countries", "far", "cities", "city", "continents", "price", "rated", "visits", "best_year", "first"];

/**
 * The facts of a list, the ones that say most first. A fact without an answer, or with one that says nothing ("1 country"),
 * is left out, so nobody sees an empty row. `name` is how a thing is called in the app;
 * `near` is shorter, for two in one line: the city of a restaurant.
 */
export function listFacts(raw: RawFacts, category: string | null, name: (t: ThingRef) => string, near = name, outOf: OutOf = 5): Fact[] {
  const { places, nums, groups, far } = raw;
  const all = new Map<string, Fact>();
  const add = (key: string, value: string, label: string, thing: ThingRef | null = null, note: string | null = thing && name(thing)) =>
    all.set(key, { key, value, label, short: SHORT[key] ?? label, note, thing });
  // A record only counts when nearly everything you ticked has the number, a sum when all of it has.
  const known = (k: keyof RawFacts["nums"], share = 0.8) => { const x = nums[k]; return x && x.n >= 2 && x.n >= raw.done * share ? x : null; };

  for (const [kind, key, label] of [["country", "countries", "countries"], ["city", "cities", "cities"], ["continent", "continents", "continents"]] as const) {
    const p = places[kind];
    if (p && p.n > 1) add(key, num(p.n), label);
  }
  if (places.city && places.city.most > 1 && raw.done > places.city.most) add("city", num(places.city.most), "most in one city", null, places.city.top);
  if (far && far.km >= 1) {
    const [a, b] = far.b && near(far.a) !== near(far.b) ? [near(far.a), near(far.b)] : [name(far.a), far.b && name(far.b)];
    if (b) add("far", km(far.km), "furthest apart", null, `${a} and ${b}`);
    else all.set("far", { key: "far", value: km(far.km), label: "furthest from home", short: "furthest", note: name(far.a), thing: far.a, own: true });
  }
  // Only for the category that means it: a race track has a length too, and nobody travelled it.
  const cap = category === "stadium" && known("capacity"), high = category === "climb" && known("height_m");
  const rail = category === "rail_journey" && known("length_km"), lego = category === "lego_set" && known("pieces");
  if (cap) add("capacity", num(cap.max), "most seats", cap.max_ref);
  if (high) add("height", `${num(high.max)} m`, "highest", high.max_ref);
  if (rail) {
    if (rail.n === raw.done) add("ridden", `${num(rail.sum)} km`, "in all");
    add("longest", `${num(rail.max)} km`, "longest", rail.max_ref);
  }
  if (lego) {
    if (lego.n === raw.done) add("pieces", num(lego.sum), "pieces in all");
    add("biggest", num(lego.max), "most pieces", lego.max_ref);
    const y = known("year");
    if (y) add("oldest_set", String(y.min), "oldest set", y.min_ref);
  }
  const since = (category === "musical" || category === "opera" || category === "festival") && known("first_year");
  if (since) add("first_year", String(since.min), "oldest", since.min_ref);
  const listed = category === "whs" && known("dateInscribed");
  if (listed) add("inscribed", String(listed.min), "earliest on the list", listed.min_ref);
  if (groups.make && groups.make.n > 1) add("makes", num(groups.make.n), "makes");
  if (groups.make && groups.make.most > 1) add("make", num(groups.make.most), "most of one make", null, groups.make.top);
  if (groups.author && groups.author.most > 1) add("author", num(groups.author.most), "most by one author", null, groups.author.top);
  if ((category === "book" || category === "film") && raw.decade && raw.decade.most > 1) {
    add("decade", `${raw.decade.from}s`, "most from", null, `${num(raw.decade.most)} of your ${num(raw.done)}`);
  }
  if (raw.rated) add("rated", outOf === 10 ? ratingText(raw.rated.rating, 10) : `★ ${ratingText(raw.rated.rating, 5)}`, "best rated", raw.rated.ref, name(raw.rated.ref) + (raw.rated.n > 1 ? ` +${num(raw.rated.n - 1)}` : ""));
  if (raw.price) {
    const { eur, currency, ref } = raw.price;
    all.set("price", { key: "price", value: priceText(raw.price), label: "most expensive", short: SHORT.price, thing: ref, own: true,
      note: name(ref) + (eur && currency !== "EUR" ? `, about ${priceText({ amount: eur, currency: "EUR" }, eur >= 10)}` : "") });
  }
  if (raw.visits) add("visits", `${num(raw.visits.n)}×`, "most often", raw.visits.ref);
  if (raw.first && raw.dated > 1) add("first", String(raw.first.year), "first", raw.first.ref);
  if (raw.best_year && raw.best_year.n > 1 && raw.dated > raw.best_year.n) add("best_year", num(raw.best_year.n), "most in one year", null, String(raw.best_year.year));

  const order = [...new Set([...(FIRST[category ?? ""] ?? []), ...REST, ...all.keys()])];
  return order.flatMap((k) => all.get(k) ?? []);
}
