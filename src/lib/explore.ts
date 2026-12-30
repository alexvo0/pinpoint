import { headingOf, plural } from "@/lib/categories";
import { manyOf } from "@/lib/runs";
/** The search field on Explore, so the bar on top can put the cursor there. */
export const FIND_ID = "find";

/** "in the Netherlands", "in Cape Town". */
export const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
/** What a catalogue holds, "All artists" for Concerts. When its name isn't that of its category the name says it best: "All theatres" (venues), "All McDonald's". */
const allOf = (name: string, key: string | null) =>
  `All ${key && headingOf(key) === name ? plural(key, 2) : /.[A-Z]/.test(name) ? name : name.toLowerCase()}`;
/** Of races people take part in, whose kind would say "events". */
const race = (l: { categoryKey: string | null; under?: string | null; word?: string | null }) => l.categoryKey === "event" && l.word === "finished" && !!manyOf(l.under);
/** The small line below a list you don't follow. A catalogue never says how many things it has (Alex, 28 Dec 2026): "All artists", or where it is. */
export const sizeText = (l: { name: string; total: number; categoryKey: string | null; /** The category it stands under. */ under?: string | null; /** Its own word beside a count: "finished" for races people take part in, not for those they watch. */ word?: string | null; catalogue?: boolean }, place?: string | null) =>
  !l.catalogue ? !place && race(l) ? `${l.total.toLocaleString("en")} ${manyOf(l.under, l.total)}` : countText(l.total, l.categoryKey, place) : !place ? race(l) ? `All ${manyOf(l.under)}` : allOf(l.name, l.categoryKey) : place === "Worldwide" ? place : `In ${inPlace(place)}`;
/** "34 car models", or with a place "33 in Amsterdam": how large a list is that you don't follow. What you have of it already stands on the list itself. */
export const countText = (total: number, categoryKey: string | null, place?: string | null) =>
  `${total.toLocaleString("en")} ${!place ? plural(categoryKey, total) : place === "Worldwide" ? "worldwide" : `in ${inPlace(place)}`}`;