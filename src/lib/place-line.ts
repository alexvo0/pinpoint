// What stands below a name as the place it is in: the city, else the country. One kind of thing always says the same on a list.

/** A run is of kind event; a list of runs says "run" for it, because its name has the city already. */
/** Kinds that mostly lie outside a town: always the country. We know a town for few of them, and it is often only the nearest one ("Visp" for Saas-Fee). Buildings say their town. */
const ITSELF = new Set(["ski_resort", "race_track", "whs", "whs_component", "national_park", "festival", "rail_journey", "climb", "walk", "run", "mountain"]);

const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
/** Where our own name of a country is another one than that of the browser. */
const OURS: Record<string, string> = {
  AG: "Antigua and Barbuda", AX: "Åland", BA: "Bosnia and Herzegovina", CD: "DR Congo", CG: "Republic of the Congo", CI: "Ivory Coast", CZ: "Czechia", HK: "Hong Kong",
  KN: "Saint Kitts and Nevis", LC: "Saint Lucia", MM: "Myanmar", MO: "Macau", PS: "Palestine", TR: "Türkiye",
};
const landOf = (code: string) => { try { return OURS[code] ?? names.of(code) ?? null; } catch { return null; } };

/** The place to show for a thing, from its city or country (`place`) and the code of its country. */
export const placeOf = (type: string, place: string | null | undefined, country: string | null | undefined): string | null =>
  (ITSELF.has(type) && country ? landOf(country) : null) ?? place ?? null;

/** The same where both come as one text, "Kufstein, Austria". */
export const placeOnMap = (type: string, place: string | null): string | null => (ITSELF.has(type) ? place?.split(", ").at(-1) ?? null : place);

/** It never says its city. */
export const saysCountry = (type: string) => ITSELF.has(type);
