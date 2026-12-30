import { headingOf, plural } from "@/lib/categories";
import { manyOf } from "@/lib/runs";
/** The search field on Explore, so the bar on top can put the cursor there. */
export const FIND_ID = "find";

/** "in the Netherlands", "in Cape Town". */
export const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
/** What a catalogue holds, "All artists" for Concerts. When its name isn't that of its category the name says it best: "All theatres" (venues), "All McDonald's". */
const allOf = (name: string, key: string | null) =>
  `All ${key && headingOf(key) === name ? plural(key, 2) : /.[A-Z]/.test(name) ? name : name.toLowerCase()}`;
/** Of races, whose kind would say "events": "sportives" on a list of those people take part in, "races" where they go and watch. */
const races = (l: { categoryKey: string | null; under?: string | null; /** Its own word beside a count: "finished" says that people take part. */ word?: string | null }, n: number): string | null =>
  l.categoryKey !== "event" || !manyOf(l.under) ? null : l.word === "finished" ? manyOf(l.under, n) : n === 1 ? "race" : "races";
/** The small line below a list you don't follow. A catalogue never says how many things it has (Alex, 28 Dec 2026): "All artists", or where it is. */
export const sizeText = (l: { name: string; total: number; categoryKey: string | null; /** The category it stands under. */ under?: string | null; word?: string | null; catalogue?: boolean }, place?: string | null) =>
  !l.catalogue ? !place && races(l, l.total) ? `${l.total.toLocaleString("en")} ${races(l, l.total)}` : countText(l.total, l.categoryKey, place) : !place ? l.word === "finished" && races(l, 2) ? `All ${races(l, 2)}` : allOf(l.name, l.categoryKey) : place === "Worldwide" ? place : `In ${inPlace(place)}`;
/** "34 car models", or with a place "33 in Amsterdam": how large a list is that you don't follow. What you have of it already stands on the list itself. */
export const countText = (total: number, categoryKey: string | null, place?: string | null) =>
  `${total.toLocaleString("en")} ${!place ? plural(categoryKey, total) : place === "Worldwide" ? "worldwide" : `in ${inPlace(place)}`}`;