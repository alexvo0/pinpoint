import { plural } from "@/lib/categories";
/** "1" when somebody wants Explore on a map. It says nothing about where they are. */
export const MAP_COOKIE = "map";
/** The search field on Explore, so the bar on top can put the cursor there. */
export const FIND_ID = "find";

/** "in the Netherlands", "in Cape Town". */
export const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
const yours = (done: number) => (done > 0 ? `, ${done.toLocaleString("en")} of yours count` : "");
/** "34 car models, 3 of yours count", or with a place "33 in Amsterdam": how large a list is that you don't follow, and what you have of it already. */
export const countText = (total: number, done: number, categoryKey: string | null, place?: string | null) =>
  `${total.toLocaleString("en")} ${!place ? plural(categoryKey, total) : place === "Worldwide" ? "worldwide" : `in ${inPlace(place)}`}${yours(done)}`;
