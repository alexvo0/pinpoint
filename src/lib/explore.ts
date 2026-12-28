import { headingOf, plural } from "@/lib/categories";
/** "1" when somebody wants Explore on a map. It says nothing about where they are. */
export const MAP_COOKIE = "map";
/** The search field on Explore, so the bar on top can put the cursor there. */
export const FIND_ID = "find";

/** "in the Netherlands", "in Cape Town". */
export const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
/** What a catalogue holds, "All artists" for Concerts. When its name isn't that of its category the name says it best: "All theatres" (venues), "All McDonald's". */
const allOf = (name: string, key: string | null) =>
  `All ${key && headingOf(key) === name ? plural(key, 2) : /.[A-Z]/.test(name) ? name : name.toLowerCase()}`;
/** The small line below a list you don't follow. A catalogue never says how many things it has (Alex, 28 Dec 2026): "All artists", or where it is. */
export const sizeText = (l: { name: string; total: number; categoryKey: string | null; catalogue?: boolean }, place?: string | null) =>
  !l.catalogue ? countText(l.total, l.categoryKey, place) : !place ? allOf(l.name, l.categoryKey) : place === "Worldwide" ? place : `In ${inPlace(place)}`;
/** "34 car models", or with a place "33 in Amsterdam": how large a list is that you don't follow. What you have of it already stands on the list itself. */
export const countText = (total: number, categoryKey: string | null, place?: string | null) =>
  `${total.toLocaleString("en")} ${!place ? plural(categoryKey, total) : place === "Worldwide" ? "worldwide" : `in ${inPlace(place)}`}`;
