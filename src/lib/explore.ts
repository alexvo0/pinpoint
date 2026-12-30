import { plural } from "./categories.ts";
import { manyOf } from "./runs.ts";
import { TOTAL_UP_TO } from "./total.ts";
/** The search field on Explore, so the bar on top can put the cursor there. */
export const FIND_ID = "find";

/** "in the Netherlands", "in Cape Town". */
export const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
/** Of races, whose kind would say "events": "sportives" on a list of those people take part in, "races" where they go and watch. */
const races = (l: { categoryKey: string | null; under?: string | null; /** Its own word beside a count: "finished" says that people take part. */ word?: string | null }, n: number): string | null =>
  l.categoryKey !== "event" || !manyOf(l.under) ? null : l.word === "finished" ? manyOf(l.under, n) : n === 1 ? "race" : "races";
/** Kinds whose word says little on a short list: "78 circuits" and "92 tournaments" from the name of the list say more than race tracks and events. */
const VAGUE = ["event", "race_track", "stadium", "wonder"];
const named = (l: { name: string; categoryKey: string | null }) => (VAGUE.includes(l.categoryKey ?? "") ? / ([a-z]+s)$/.exec(l.name)?.[1].replace(/^winners$/, "") : "") || null;
/**
 * The small line below a list you don't follow (Alex, 30 Dec 2026): only how long it is when that is something to finish, up to a
 * hundred things ("25 films"), or where it is ("In Amsterdam"). "All football venues" below "Football venues" said nothing, so nothing stands there.
 */
export function sizeText(l: { name: string; total: number; categoryKey: string | null; /** The category it stands under. */ under?: string | null; word?: string | null; catalogue?: boolean }, place?: string | null): string | null {
  if (!l.catalogue && l.total <= TOTAL_UP_TO) return place ? countText(l.total, l.categoryKey, place) : `${l.total.toLocaleString("en")} ${races(l, l.total) ?? (l.total === 1 ? null : named(l)) ?? plural(l.categoryKey, l.total)}`;
  return !place ? null : place === "Worldwide" ? place : `In ${inPlace(place)}`;
}
/** "34 car models", or with a place "33 in Amsterdam": how large a list is that you don't follow. What you have of it already stands on the list itself. */
export const countText = (total: number, categoryKey: string | null, place?: string | null) =>
  `${total.toLocaleString("en")} ${!place ? plural(categoryKey, total) : place === "Worldwide" ? "worldwide" : `in ${inPlace(place)}`}`;