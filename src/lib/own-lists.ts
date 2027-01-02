import type { Hue, IconName, ListLook } from "@/lib/categories";
import type { LogInput } from "@/lib/log-input";
import type { Moment } from "@/lib/log-lines";
import { close, plain } from "./list-words.ts";

// What making a list needs on both sides: types, reading pasted names, and guessing the category.

export type Found = { /** How well known it is among all of its kind, 1 first (cities only). */ known?: number | null; /** You added it yourself, by this name. */ mine?: boolean; /** Somewhere else than the city the list is about. */ far?: boolean; id: string; name: string; type: string; country: string | null };
/** The list, or the part of it, somebody picks from for a list of their own. */
export type Source = { list: string; slug: string; name: string; part: { id: string; name: string } | null; /** A part by a fact, such as "setting:indoor". */ fact: string | null; /** A subset of it, so not a ranking. */ some: boolean };
/** "Karting tracks, Netherlands, Indoor" */
export const sourceName = (s: { name: string; part: string | null; fact: string | null }) => {
  const value = s.fact?.split(":")[1];
  // "K-pop artists" says it already.
  return [s.name, s.part, value && !s.name.toLowerCase().includes(value) && value[0].toUpperCase() + value.slice(1)].filter(Boolean).join(", ");
};
/** A thing on it. done: they ticked it, and those come first. */
export type SourceThing = Found & { done: boolean; place: string | null };
export type NameMatch = { name: string; exact: Found[] | null; like: Found[] | null };
/** Where something is. country: ISO code. osm: its id on OpenStreetMap, such as N240109189. overture: the start of its id at Overture Maps. kind: what it is there ("yoga studio"). */
export type Place = { lat: number; lng: number; country?: string; city?: string; address?: string; osm?: string; overture?: string; kind?: string };
/** Something of ours, or a place out of our files, that fits a list with this name. line: what stands below it. */
export type Idea = { pick: Pick; line: string | null; kind?: string };
/** from: the list they come from. */
export type Ideas = { from: string | null; ideas: Idea[] };
/** One thing to put on a list: one that exists, or a new name. `note` is the line below it. */
export type Pick = (Found | { id?: undefined; name: string; type?: string; place?: Place; /** The words of where it is, from a file: they find the spot later. */ address?: string }) & { note?: string; /** What was filled in below it before the list is there. */ visits?: LogInput[]; /** Pasted, and it could be several things: asked later, on the list. */ which?: boolean; /** What it could be, as long as the page is open. */ options?: Found[] };
/** A place from the open data we search in: not a thing of ours until somebody adds it. */
export type KnownPlace = { name: string; kind: string; line: string; type?: string; place: Place };
/** Places in our own files. When that fails there are just none: our things and the map are still there. */
export const knownPlaces = (q: string, list = ""): Promise<KnownPlace[]> => fetch("/places", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, list }) })
  .then((r) => (r.ok ? r.json() : []));
/** Tells picks apart: two new things with one name are two when they stand somewhere else. */
export const pickKey = (p: Pick) => p.id ?? `new ${p.name.toLowerCase()}${p.place ? ` ${p.place.lat} ${p.place.lng}` : ""}`;
export type OwnRow = { id: string; name: string; type: string; /** What it is, when it came from the places we search in: "yoga studio". */ kind?: string | null; rank: number | null; note: string | null; /** You may take it off. */ off: boolean; /** Who put it there, when that was somebody else. */ by: string | null; mine: boolean; countries: string[] | null; /** It could be several things of ours. */ which: boolean; /** What you show with it on this list. */ photos: ListPhoto[]; /** As `my_moments()` gives them: for `readMoments()`. */ moments?: unknown };
export type { Moment };
export type ListPhoto = { id: string; path: string };
/** A list you do together, as my_together() gives it. shown: whether the others see your ticks, null when you were not asked yet. done: null for you, and for who keeps their ticks to themselves. ticks: who ticked a thing, by thing. */
export type Together = { shown: boolean | null; people: { id: string; username: string | null; name: string; photo: string | null; mine: boolean; done: number | null }[]; ticks: Record<string, string[]> };
export type OwnList = {
  id: string; /** adder: somebody else's list that you may put things on. */ role: "maker" | "adder"; name: string; slug: string; description: string | null; default_order: string | null; category: string; /** Its own category, when its things don’t say it. */ under: string | null; themes: string[] | null; details: string[] | null;
  /** How many others must follow it before Pinpoint checks it by itself. */ check_at: number;
  tick_word: string | null; /** Its counts show a total: always, never, or what fits. */ show_total: boolean | null;
  icon: string | null; hue: string | null; /** Out of sight after a report: it cannot be public. */ taken_down: boolean;
  public: boolean; /** Private, but friends of its maker see it. */ friends: boolean; /** The people on it see who ticked what. */ together: boolean; /** Who made it. */ by: string; /** What others suggested and nobody answered yet. */ ideas: number; review: "none" | "waiting" | "approved" | "declined"; /** Why it was not approved. */ reason: string | null; followers: number;
  /** It has an order of its own. */ ranked: boolean; /** That order shows as numbers. */ numbers: boolean; /** Others see it with large photos. */ guide: boolean; things: number; found: number; rows: OwnRow[];
};
/** One thing in the pop-up with what needs a look. */
export type LookThing = { id: string; name: string; type: string; kind?: string | null; place?: string | null; year?: number | null; closed?: string; reopens?: string };
/** What needs a look on a list of yours; what is empty is left out. new: on the list it was copied from (`from`) and not yet on this one. */
export type ListCare = { closed?: LookThing[]; twice?: [LookThing, LookThing][]; new?: LookThing[]; from?: { name: string; slug: string } };
/** One list you made, for "Add to a list" on a thing. */
export type ListFor = { id: string; name: string; category: string | null; icon: string | null; hue: string | null; on: boolean };
/** A list of ours, or a part of one, that is nearly the same as what somebody is making. */
export type SameList = { slug: string; name: string; part: string | null; part_name: string | null; /** Only of a type, see PartRef. */ fact: string | null; own: string | null; total: number };
/** A type of one of our lists that somebody names: "Ferrari cars". name: what following it is called. */
export type NamedType = { list: string; slug: string; name: string; part: string; fact: string; total: number; followed: boolean };
/** opened, ticked and new: in the last seven days. average: how many each follower did. */
export type ListStats = { opened: number; ticked: number; new: number; average: number | null; name: string; slug: string; followers: number; counted: number; enough: boolean; rows: { id: string; name: string; n: number }[] };
export type ListSuggestion = { id: string; kind: "missing" | "not_here" | "text" | "category" | "other"; value: string; note: string | null };
/** Links to a list, and who came in through one. */
/** Who else has a list of yours, so it is not deleted by a swipe. */
export type Held = { followers: number; helpers: number };
export type ListLinks = { look: string | null; add: string | null; people: Person[] };
/** can_add: may change what is on the list; otherwise they suggest. */
export type Person = { id: string; name: string; username: string | null; photo: string | null; can_add: boolean };
/** Who sees a list you make. */
export type Sees = "private" | "friends" | "public";
export const seesOf = (l: { public: boolean; friends: boolean }): Sees => (l.public ? "public" : l.friends ? "friends" : "private");
/** Suggested for a list of somebody. `who` is empty when it is your own. */
export type ListIdea = { id: string; kind: "add" | "off" | "tip"; name: string; note: string | null; thing: string | null; type: string; what: string | null; place: string | null; country: string | null; who: { name: string } | null };
/** What somebody else changed on your list, to put back. */
export type ListChange = { id: string; action: "add" | "off" | "move" | "note"; n: number; name: string | null; who: string; when: string };
/** `asks`: the log details this category has already, by key, with their label. */
export type CategoryOption = { key: string; name: string; under: string | null; asks: { key: string; label: string; /** Asked at once, not behind a button. */ first: boolean }[]; /** Where its lists stand in Explore. */ themes: string[] };
/** A category as people choose it: what they are into. */
export type Heading = { key: string; name: string; themes: string[] };
export type OwnResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Log details a maker can add to a list. The database checks the same four. */
export const EXTRA_DETAILS = [{ key: "venue", label: "Where" }, { key: "rating", label: "Rating" }, { key: "companions", label: "Who you were with" }, { key: "note", label: "Note" }] as const;

/** What people read for a list with large photos. The name may still change, so it stands only here. */
export const VISUAL = "Visual list";
/** What such a list needs, as `visual_needs()` counts it. photos: how many things have none yet. */
export type VisualNeeds = { cover: boolean; line: boolean; things: number; photos: number; name: boolean; face: boolean; ready: boolean };
export type CoverPhoto = { id: string; path: string; name: string };
/** on: its maker turned it on. shows: others see it that way. until: something is missing, and from this day it shows as a checklist. */
/** What a list says whose maker is paid for it. */
export const SPONSORED = "Sponsored";
export type Visual = { on: boolean; shows: boolean; until: string | null; paid: boolean; mine: boolean; needs: VisualNeeds; cover: CoverPhoto | null; photos: CoverPhoto[] };
export const visualDone = (n: VisualNeeds) => [n.cover, n.line, n.things >= 5 && n.things <= 30, n.name && n.face, n.things > 0 && !n.photos];
/** What a maker's profile needs, and what is on it. lists: public visual lists. */
export type MakerProfile = { on: boolean; username: string; instagram: string | null; website: string | null; face: boolean; bio: boolean; lists: number; public: boolean };
/** Photos with one thing on a list. The database checks the same number. */
export const MAX_PHOTOS = 3;
/** Where a photo on a list is served from. Each has a small copy beside it, for in a row. */
export const listPhoto = (path: string, small = false) =>
  `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/list-photos/${small ? smallOf(path) : path}`;
export const smallOf = (path: string) => path.replace(/\/([0-9a-f-]{36})\./, "/small-$1.");

/** A name for your own version of a list: "My best museums in Amsterdam". */
export function versionName(name: string, some: boolean): string {
  const rest = name.replace(/^(top|best|the best|my)\s+(\d+\s+)?/i, "");
  // "Museums" loses its capital, "World Heritage" and "F1 circuits" keep it.
  const plain = /^[A-Z][a-z]+$/.test(rest.split(" ")[0]) && !/^\S+ [A-Z]/.test(rest) ? rest[0].toLowerCase() + rest.slice(1) : rest;
  return `My ${some ? "" : "best "}${plain}`.slice(0, 120);
}

/** The most names one paste can hold. The database checks the same number. */
export const MAX_NAMES = 500;

/** Splits pasted text into names: one per line, without bullets or numbers in front. */
export const splitNames = (text: string, max = 2000) =>
  [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,4}[.)])\s+/, "").trim()).filter(Boolean))].slice(0, max);

/**
 * What somebody says their list is of. It gives the list its category, or only a theme when the things on it decide that,
 * and so what logging asks. `words`: names that say it by themselves, in English and Dutch.
 */
export const KINDS: { key: string; label: string; category: string | null; themes?: string[]; words: RegExp; add?: string }[] = [
  { key: "concerts", label: "Concerts", category: "artist", words: /\b(concert(s|en)?|gigs?|live music|bands?|artists?|artiesten|optredens?|festivals?)\b/, add: "Add an artist, show or festival" },
  { key: "shows", label: "Shows", category: "musical", words: /\b(musicals?|theat(re|er)s?|shows?|voorstellingen|plays|comedy|cabaret|opera'?s?)\b/, add: "Add a show" },
  { key: "places", label: "Places", category: null, themes: ["travel"], words: /\b(places|plekken|cities|steden|beach(es)?|strand(en)?|trips?|holidays?|walks?|hikes?|viewpoints?|parks?|lakes?)\b/ },
  { key: "food", label: "Food", category: null, themes: ["food"], words: /\b(food|eten|restaurants?|snacks?|dish(es)?|pizza'?s?|burgers?|ice ?creams?|beers?|bier(en|tjes)?|wines?|wijnen|coffees?|caf[eé]s?|bars?)\b/, add: "Add a dish, a place or paste names" },
  { key: "films", label: "Films", category: "film", words: /\b(films?|movies?|cinema)\b/, add: "Add a film, or paste names" },
  { key: "books", label: "Books", category: "book", words: /\b(books?|boeken|novels?|reading)\b/, add: "Add a book, or paste names" },
  { key: "else", label: "Something else", category: null, words: /(?!)/ },
];
/** Kinds that we know far more names of than things (src/lib/name-files.ts). */
export const TITLES = ["film", "book", "series", "video_game"];
export const guessKind = (name: string) => KINDS.find((k) => k.words.test(name.toLowerCase()))?.key ?? null;
const EATEN = new Set(["restaurant", "mcdonalds", "pub", "food_chain"]);
/** The other way round, for a list that is there: from its category and, without one of its own, its theme. */
export function kindOf(category: string, themes: string[]): string {
  if (category === "festival") return "concerts";
  if (EATEN.has(category)) return "food";
  return KINDS.find((k) => k.category === category)?.key
    ?? (category === "other" ? KINDS.find((k) => k.themes?.some((t) => themes.includes(t)))?.key : themes.includes("travel") ? "places" : undefined) ?? "else";
}
/** What a list of this kind says it asks. What and who you saw is only asked of the few landmarks with concerts (the Colosseum), so a list of landmarks says nothing about it. A stadium is for that. */
export const asksOf = (key: string, asks: CategoryOption["asks"]): CategoryOption["asks"] => (key !== "stadium" && asks.some((a) => a.key === "saw") ? asks.filter((a) => a.key !== "saw" && a.key !== "acts") : asks);
const ASK: Record<string, string> = { date: "date", companions: "who with", acts: "who you saw", visibility: "" };
/** "venue, date, who with": what is asked at once, and what the maker added. */
export function askWords(category: CategoryOption | undefined, details: string[]): string[] {
  const asks = category?.asks.length ? category.asks.filter((a) => a.first) : [{ key: "date", label: "When" }];
  const extra = EXTRA_DETAILS.filter((d) => details.includes(d.key) && !asks.some((a) => a.key === d.key));
  return [...asks, ...extra].map((a) => ASK[a.key] ?? a.label.toLowerCase()).filter(Boolean);
}
/** What stands below a name that has nothing filled in: "Add venue and date". Null when there is no where or who to ask. */
export function askLine(category: CategoryOption | undefined, details: string[]): string | null {
  const venue = category?.asks.find((a) => a.key === "venue");
  if (category?.asks.some((a) => a.key === "acts")) return "Add date and who you saw";
  if (venue) return `Add ${venue.label.toLowerCase()} and date`;
  return details.includes("venue") ? "Add where and when" : null;
}

/** The category most of these things share, when that is at least half of them. Otherwise "Something else". */
export function guessCategory(types: string[], options: CategoryOption[]): string {
  const under = new Map(options.map((o) => [o.key, o.under]));
  const top = (t: string) => under.get(t) ?? t;
  const count = (keys: string[]) => [...keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
  const best = count(types.map(top));
  if (!best || best[1] * 2 < types.length) return "other";
  // McDonald's alone stays McDonald's; together with other restaurants it is Restaurants.
  const own = new Set(types.filter((t) => top(t) === best[0]));
  const only = own.size === 1 ? [...own][0] : best[0];
  return options.some((o) => o.key === only) ? only : options.some((o) => o.key === best[0]) ? best[0] : "other";
}

const LOOKS: [RegExp, IconName, Hue][] = [
  [/\b(birds?|vogels?|wildlife|animals?|dieren)\b/, "PawPrint", "nature"], [/\b(records?|vinyl|lps?|albums?|platen)\b/, "MusicNotes", "music"], [/\bwhisk(y|ys|ies|ey|eys)\b/, "Wine", "burger"], [/\bthings to do\b/, "Star", "cycling"],
  [/\b(beers?|bier|brewer(y|ies)|pubs?|kroeg(en)?|biergartens?)\b/, "BeerStein", "food"], [/\b(cocktails?|bars?)\b/, "Martini", "music"], [/\b(ice ?creams?|gelat(o|eria)s?|ijsjes|ijssalons?)\b/, "IceCream", "football"],
  [/\bpizz/, "Pizza", "burger"], [/\bburgers?\b/, "Hamburger", "burger"], [/\b(coffee|koffie|cafes?)\b/, "Coffee", "burger"], [/\b(wines?|wijn|winer)/, "Wine", "football"],
  [/\b(camp(ing|sites?)s?|tents?)\b/, "Tent", "nature"], [/\b(lighthouses?|vuurtoren)/, "Lighthouse", "motor"], [/\b(bridges?|brug(gen)?)\b/, "Bridge", "travel"], [/\b(castles?|kasteel|kastelen|forts?)\b/, "CastleTurret", "art"],
  [/\b(church(es)?|cathedrals?|kerk(en)?)\b/, "Church", "art"], [/\b(walks?|wandel|trails?)/, "Footprints", "nature"], [/\b(photo|foto)/, "Camera", "film"], [/\b(board ?games?|bordspel)/, "DiceFive", "lego"],
  [/\b(yoga|pilates|tai chi)\b/, "PersonSimpleTaiChi", "nature"], [/\b(gyms?|fitness|sportschool)\b/, "Barbell", "motor"],
  [/\b(dogs?|hond(en)?)\b/, "Dog", "cycling"], [/\b(fish(es|ing)?|diving|vissen|duiken)\b/, "Fish", "travel"], [/\b(beach(es)?|strand(en)?|surf(ing)?|lakes?|meren)\b/, "Waves", "travel"], [/\b(hotels?|hostels?)\b/, "Bed", "book"],
  [/\b(cinemas?|bioscop(en)?)\b/, "FilmSlate", "film"], [/\b(theatres?|theaters?)\b/, "MaskHappy", "art"], [/\b(galler(y|ies)|street art)\b/, "PaintBrush", "art"], [/\b(music|jazz|record shops?|dance club)\b/, "MusicNotes", "music"], [/\b(parks?|gardens?|forests?)\b/, "Tree", "nature"],
  [/\b(book ?shops?|books?|boeken)\b/, "BookOpen", "book"], [/\b(games?|spelletjes)\b/, "GameController", "film"], [/\b(dates?|romantic|love)\b/, "Heart", "football"], [/\b(favou?rites?|best|top)\b/, "Star", "cycling"],
];
/** A first icon and colour. Only a list without a category of its own needs one from its name. */
export function guessLook(name: string, category: string): ListLook {
  const hit = category === "other" ? LOOKS.find(([word]) => word.test(name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) : undefined;
  return { icon: hit?.[1] ?? null, hue: hit?.[2] ?? null };
}
const WORDS: [RegExp, string][] = [
  [/\b(own|owned|collect(ion|ed)?|verzameling|vinyl)\b/, "owned"], [/\b(saw|seen|spotted|birds?|vogels?|gezien|wildlife|animals?)\b/, "seen"], [/\b(tried|tasted|tastings?|whisk(y|ys|ies|ey|eys)|beers?|bieren|wines?|wijnen|cheeses?|kazen|geproefd|to eat|recipes?)\b/, "tried"],
  [/\b(played|board ?games?|bordspellen|spelletjes)\b/, "played"], [/\b(climbed|munros?|summits?|peaks?)\b/, "climbed"], [/\b(been|visited|places|plekken|bezocht)\b/, "visited"], [/\bread\b/, "read"],
];
/** The word beside the count of a list without a category of its own: "3 of 8 seen". Null: done. */
export const guessWord = (name: string): string | null => WORDS.find(([w]) => w.test(name.toLowerCase()))?.[1] ?? null;
/** Somebody who tasted them, or picks the best, wants stars: those are asked without setting anything up. */
export const guessDetails = (name: string): string[] => (/\b(best|top|beste|favou?rites?|tasted|tastings?|tried|whisk(y|ys|ies|ey|eys)|beers?|bieren|wines?|wijnen|geproefd)\b/i.test(name) ? ["rating"] : []);

/** To start with when no theme fits (Alex, 28 Dec 2026). The year is that of the moment. */
export const examples = (year: number): string[] => [`Things to do in ${year}`, "Birds I saw", "Records I own", "Whiskies", "Board games"];
/** A list somebody made before there was an account: names, and which of them are ticked. */
export type StartList = { name: string; items: { name: string; on: boolean }[] };

/** The icon of what something is ("yoga studio"), when its category says nothing. */
export const kindLook = (type: string, kind: string | null | undefined): ListLook | null => (type === "other" && kind ? guessLook(kind, "other") : null);

/** A list of one of these holds nothing else, unless somebody says so. */
export const ONE_KIND = new Set(["film", "book", "country", "car", "lego_set"]);

// Pasted names (Alex, 28 Dec 2026): one becomes a thing of ours only when that fits the list. On "Birds I saw" the
// Kingfisher is no city in the United States: it stays the words somebody typed, and nothing is asked.
/** Kinds that go together on a list. */
export const TOGETHER = [["country", "territory"], ["city", "capital"], ["restaurant", "mcdonalds", "pub"], ["artist", "festival"], ["whs", "wonder"], ["musical", "play", "opera"]];
export const NO_PLACE = new Set(["artist", "film", "book", "series", "video_game", "car", "lego_set", "musical", "play", "opera", "airline", "plane_type", "food_chain", "event", "other"]);
/** What the name of a list says is on it, besides the names of our categories. "Countries and cities" holds both. */
const SAYS: [RegExp, string[]][] = [
  [/\b(restaurants?|eten|food|pizza'?s?|pizzerias?|burgers?|dinner|lunch|brunch|coffees?|koffie|caf[eé]s?|bars?|pubs?|bakery|bakeries)\b/, ["restaurant", "mcdonalds", "pub"]],
  [/\b(fast ?food|chains?)\b/, ["food_chain"]],
  [/\b(museums?|musea|galler(y|ies))\b/, ["museum"]], [/\b(countries|country|landen)\b/, ["country", "territory"]], [/\b(cities|city ?trips?|capitals?|steden|stedentrips?)\b/, ["city", "capital"]],
  [/\b(festivals?)\b/, ["festival"]], [/\b(concert(s|en)?|gigs?|live music|bands?|artists?|artiesten|optredens?|singers?|djs?)\b/, ["artist", "festival"]],
  [/\b(musicals?|voorstellingen|plays|(?<!tv )shows?|theatre|theater|west end|broadway|operas?)\b/, ["musical", "play", "opera"]], [/\b(films?|movies?|cinema)\b/, ["film"]], [/\b(books?|boeken|novels?|comics?|manga)\b/, ["book"]], [/\b(series|tv shows?)\b/, ["series"]], [/\bvideo ?games?\b/, ["video_game"]],
  [/\b(stadi(on|ums?|a)|arenas?|venues?|theat(re|er)s?|concert halls?|football grounds?)\b/, ["stadium"]], [/\b(cars?|auto'?s)\b/, ["car"]], [/\blego\b/, ["lego_set"]], [/\b(race ?tracks?|circuits?)\b/, ["race_track"]],
  [/\b(world heritage|unesco)\b/, ["whs", "wonder"]], [/\b(national parks?|nationale parken)\b/, ["national_park"]], [/\b(climbs?|cols?|mountain passes)\b/, ["climb"]], [/\bairports?\b/, ["airport"]], [/\b(stations?|tube stops?)\b/, ["station"]], [/\b(railways?|railroads?|metros?|metro systems?|subways?|steam trains?|train (rides?|journeys?))\b/, ["rail_journey"]], [/\bairlines?\b/, ["airline"]],
];
export const ANYWHERE = /\b(places|plekken|travels?|reizen|trips?|holidays?|vakanties?|bucket ?list|destinations?)\b/;
/** Where somebody saw something, as the words of a file. */
export type VenueWords = { name: string; city?: string };
/** What it can be of ours, all in the city that was said when there is one. */
export type VenueMatch = VenueWords & { found: { id: string; name: string; city: string | null; type: string; /** Its other names that look like it. */ also?: string[] | null; /** One where musicals and plays are. */ shows?: boolean }[] | null };
/** The one place it is, however "theatre" was typed: the same name, then one with typing mistakes, then only a part of it ("Carré"), when we know the city. Null when that is none or several. */
export function pickVenue(m: VenueMatch): NonNullable<VenueMatch["found"]>[number] | null {
  const words = (s: string) => core(s).map((w) => w.replace(/^theath?(re|er)$/, "theatre")), typed = words(m.name), own = typed.filter((w) => w !== "theatre");
  if (!own.length) return null;
  const all = (m.found ?? []).map((f) => ({ f, w: [f.name, ...(f.also ?? [])].map(words) }));
  const only = (test: (w: string[]) => boolean) => { const hits = all.filter((x) => x.w.some(test)), stage = hits.filter((x) => x.f.shows); return hits.length < 2 ? hits[0]?.f : stage.length === 1 ? stage[0].f : "several"; };
  const hit = only((w) => w.join(" ") === typed.join(" ")) ?? only((w) => w.length === typed.length && w.every((x, i) => x === typed[i] || close(x, typed[i])))
    ?? (m.city && own.join("").length >= 4 ? only((w) => own.every((x) => w.includes(x))) : undefined);
  return !hit || hit === "several" ? null : hit;
}
export type Sort = string[] | "places";
/** What a list with this name holds, when the name says it. `ours`: the names of our categories, by key. */
export function sortOf(name: string, category: string | null, ours: [key: string, names: string[]][] = []): Sort | null {
  if (category && category !== "other") return TOGETHER.find((t) => t.includes(category)) ?? [category];
  const text = name.toLowerCase(), said = [...new Set(SAYS.flatMap(([w, keys]) => (w.test(text) ? keys : [])))];
  if (said.length) return said;
  const words = ` ${text.replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const key = ours.find(([, names]) => names.some((n) => n && words.includes(` ${n.toLowerCase()} `)))?.[0];
  return key ? TOGETHER.find((t) => t.includes(key)) ?? [key] : ANYWHERE.test(text) ? "places" : null;
}

// "Add addresses" only shows where the things can have one (Alex, 28 Dec 2026): not on Birds, and a city needs none.
const NO_ADDRESS = new Set(["city", "capital", "country", "territory", "state", "national_park", "climb", "festival", "rail_journey"]);
const STANDS = /\b(shops?|stores?|winkels?|yoga|pilates|gyms?|hotels?|hostels?|camp(ing|sites?)s?|lighthouses?|vuurtorens?|bridges?|brug(gen)?|castles?|kastelen|church(es)?|kerk(en)?|cathedrals?|parks?|gardens?|beach(es)?|strand(en)?|cinemas?|bioscopen|markets?|markten|sauna'?s?|spas?|playgrounds?|speeltuinen|viewpoints?|street art|breweries|wineries|bookshops?)\b/;
export const canHaveAddress = (name: string, category: string): boolean => {
  const sort = sortOf(name, category);
  return sort === "places" || (sort !== null ? sort.some((k) => !NO_PLACE.has(k) && !NO_ADDRESS.has(k)) : STANDS.test(name.toLowerCase()));
};
export type Unplaced = { placed: number; things: { id: string; name: string; /** Came along from a file. */ address: string | null }[] };

export type Fit = { sort: Sort | null; /** The country the name of the list says, or nearly all of these are in. */ country: string | null; /** Where at least half of them are: it helps to choose, but rules nothing out. */ mostly: string | null };
const most = (all: string[]): [string, number] | null => [...all.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0] ?? null;
const inSort = (sort: Sort | null, f: Found) => sort !== null && (sort === "places" ? !NO_PLACE.has(f.type) : sort.includes(f.type));
const isLand = (f: Found) => f.type === "country" || f.type === "territory";
/** What these names have in common. Without a word in the name of the list more than half of them, and at least three, have to be one kind. */
export function fitOf(rows: NameMatch[], named: Sort | null, country: string | null): Fit {
  let sort = named;
  if (!sort) {
    const lead = most(rows.flatMap((r) => [...new Set((r.exact ?? []).filter((x) => !x.mine).map((x) => x.type))]));
    if (lead && lead[0] !== "other" && rows.length >= 3 && lead[1] * 2 > rows.length) sort = TOGETHER.find((t) => t.includes(lead[0])) ?? [lead[0]];
  }
  const sure = rows.flatMap((r) => { const all = (r.exact ?? []).filter((x) => inSort(sort, x)); return all.length === 1 && all[0].country && !isLand(all[0]) ? [all[0].country] : []; });
  const lead = most(sure), share = lead ? lead[1] / sure.length : 0;
  return { sort, country: country ?? (lead && sure.length >= 4 && share >= 0.75 ? lead[0] : null), mostly: lead && share >= 0.5 ? lead[0] : null };
}
/** The things a name can be on this list. A film called "Lion King" doesn't hide the musical "The Lion King" (Alex, 29 Dec 2026). */
const fitting = (m: NameMatch, fit: Fit): { exact: boolean; all: Found[] } => {
  const fits = (x: Found) => (fit.sort ? inSort(fit.sort, x) : !!x.mine && x.type === "other"), exact = (m.exact ?? []).filter(fits);
  return exact.length ? { exact: true, all: exact } : { exact: false, all: (m.like ?? []).filter((x) => nearly(m.name, x.name) && fits(x)) };
};
export const candidates = (m: NameMatch, fit: Fit): Found[] => fitting(m, fit).all;
/** "NEMO" is in "NEMO Science Museum", and "Rijksmusem" is one letter off. "White Label" is no "White Lake". */
const nearly = (typed: string, name: string) => { const all = plain(name).split(" "); return plain(typed).split(" ").every((w) => all.some((x) => x === w || close(w, x))); };
export const LITTLE = new Set(["the", "a", "an", "de", "het", "een", "and"]);
const core = (s: string) => plain(s).replace(/ (the|a|de) musical$/, "").split(" ").filter((w, i, all) => all.length < 2 || !LITTLE.has(w) || (i > 0 && w !== "and"));
/**
 * Written a little differently, but clearly the same: "Book of Mormon" is "The Book of Mormon", "Guys & Dolls" is "Guys
 * and Dolls", and one word of a longer name may have one letter wrong (Alex, 29 Dec 2026). "Australian" is not "Austrian", and a number has to be the same.
 */
export function sameWords(typed: string, name: string): boolean {
  const a = core(typed), b = core(name), off = a.length === b.length ? a.filter((w, i) => w !== b[i]) : null;
  return !!off && (!off.length || (off.length === 1 && off[0].length >= 6 && !/\d/.test(off[0]) && a.join("").length >= 10 && close(off[0], b[a.indexOf(off[0])], 1)));
}
/** What a pasted name is: the id of a thing, "new" for only the words, or null: "Which one?" is asked. */
export function autoPick(m: NameMatch, fit: Fit): string | null {
  const { exact, all } = fitting(m, fit);
  // The same words on another list of yours are the same thing.
  const own = fit.sort ? [] : (m.exact ?? []).filter((x) => x.mine && x.type === "other");
  if (own.length === 1) return own[0].id;
  if (!all.length) return "new";
  const here = fit.country ? all.filter((x) => isLand(x) || x.country === fit.country) : all;
  // One that is clearly it needs no question, two do.
  if (!exact) { const same = here.filter((x) => sameWords(m.name, x.name)); return same.length === 1 ? same[0].id : null; }
  if (here.length === 1) return here[0].id;
  const best = fit.mostly ? here.filter((x) => x.country === fit.mostly) : [];
  if (best.length === 1) return best[0].id;
  // Paris is the one in France: far better known than the next one of that name.
  const [first, second] = here.flatMap((x) => (x.known ? [{ id: x.id, known: x.known }] : [])).sort((a, b) => a.known - b.known);
  return first && !best.length && (!second || first.known * 4 <= second.known) ? first.id : null;
}

/** A thing of ours with the name somebody typed on their own list. */
export type Known = { id: string; name: string; type: string; typed: string };
