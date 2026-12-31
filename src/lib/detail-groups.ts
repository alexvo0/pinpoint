import type { Detail } from "./suggest-details.ts";

const NAME = ["name", "a.known", "aliases", "summary", "photo"];
/** Of one kind of thing or another: all of these say where it is. */
const WHERE = ["place", "countries", "a.address", "a.area", "a.town", "a.city", "a.venue", "a.from", "a.to"];

export type DetailGroup = { key: string; label: string; details: Detail[] };
/** The details of a thing in three groups, each in the order people think of it. A group with nothing in it is left out. */
export function detailGroups(details: Detail[]): DetailGroup[] {
  const pick = (keys: string[]) => keys.flatMap((k) => details.filter((d) => d.key === k));
  const rest = details.filter((d) => !NAME.includes(d.key) && !WHERE.includes(d.key));
  return [
    { key: "name", label: "Name and photo", details: pick(NAME) },
    { key: "where", label: "Where it is", details: pick(WHERE) },
    // What it is comes first, before its numbers.
    { key: "more", label: "Details", details: [...rest.filter((d) => d.key === "category"), ...rest.filter((d) => d.key !== "category")] },
  ].filter((g) => g.details.length > 0);
}
/** "The photo" stands in a list of details as "Photo". */
export const shortLabel = (label: string) => label.replace(/^The (.)/, (_, c: string) => c.toUpperCase()).replace(/ on the map$/, "");
