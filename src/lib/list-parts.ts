import { ALL_DISTANCES } from "./runs.ts";
import type { ListLook } from "@/lib/categories";
import type { TotalRule } from "@/lib/total";
import type { Way } from "@/lib/ways";
/** A part of a list: a continent, country, US state or city, or a type. Code is the flag of a country.
 *  Only a type has these two. fact: how the address says it ("make:ferrari"); own: its name without the list ("Ferrari cars"). */
export type PartRef = { id: string; name: string; code: string | null; fact?: string | null; own?: string | null };
/** A line below a list on Home: one of its parts, with your own count. */
export type PartCount = PartRef & { done: number; total: number };

// Countries that take "the" in a sentence. The Hague has its own already.
const THE = /^(Netherlands|United |Czech Republic|Dominican Republic|Central African Republic|(Democratic )?Republic of|Philippines|Bahamas|Maldives|Gambia|Comoros|Seychelles|Vatican|.* (Islands|Emirates)$)/;
/** "the Netherlands", "Paris": a place as it reads in a sentence. */
export const inWords = (place: string) => (THE.test(place) ? `the ${place}` : place);

/** The name of a part as a list, and of a list as you follow it: "McDonald's in Amsterdam", "Ferrari cars". A type without
 *  a name of its own stands behind a comma, and so does a place when the list says "in" already. */
export const followedName = (name: string, parts?: Pick<PartRef, "name" | "own" | "fact">[] | null) => {
  if (!parts?.length) return name;
  const [one] = parts;
  if (parts.length === 1 && one.own) return one.own;
  if (parts.length > 2) return `${name}, ${parts.length} parts`;
  return parts.some((p) => p.fact) || / in /.test(name) ? `${name}, ${parts.map((p) => p.name).join(" and ")}` : `${name} in ${parts.map((p) => inWords(p.name)).join(" and ")}`;
};

/** What the address calls a part: a type by what it says, a place by its number. A type is the one with a colon. */
export const partKey = (p: Pick<PartRef, "id" | "fact">) => p.fact ?? p.id;
/** That part in the address, as one pair for the query. */
export const partQuery = (key: string): { fact: string } | { part: string } => (key.includes(":") ? { fact: key } : { part: key });
/** A type in the address: the attribute and its answer. */
export const FACT = /^[a-z_]{1,30}:[^:]{1,60}$/;
/** The address of a list, or of one part of it as a list of its own ("/l/cars/make:ferrari"). */
export const listHref = (slug: string, part?: Pick<PartRef, "id" | "fact"> | null) => `/l/${slug}${part ? `/${encodeURIComponent(partKey(part)).replace("%3A", ":")}` : ""}`;

/** What the panel that asks what you follow shows. `mode`: what Follow does on this list, see list_follow_mode() in the database. */
export type FollowChoices = {
  mode: "whole" | "both" | "part"; total: number; followed: boolean; whole: boolean; /** What they said they track, when that was asked first. */ way?: Way | null;
  parts: FollowPart[];
};
/** on: you follow it. near: where you are or logged most. */
export type FollowPart = PartRef & { total: number; on: boolean; near: boolean };

/** A part needs this many things to be followed by itself. The database says the same (list_follow_parts()). */
export const PART_MIN = 10;
/** Whether somebody can follow this part: `allowed` is what its list lets them follow. A state counts as a country. */
export const canFollowPart = (allowed: "all" | string[] | null | undefined, kind: string, members: number, whole: number) =>
  !!allowed && members >= PART_MIN && members < whole && (allowed === "all" || allowed.includes(kind === "state" || kind === "territory" ? "country" : kind));

/** A smaller list inside this one: Booker, in Books. name: without what the page says already ("Booker Prize"). done: of yours. series: what is on it says so ("WorldTour"). */
export type InsideList = { id: string; name: string; series?: boolean; slug: string; total: number; done: number; categoryKey: string | null; look: ListLook; rule: TotalRule };
/** "Booker Prize winners" stands among books, so "Booker Prize" is enough. */
export const insideName = (name: string) => name.replace(/ winners$/, "");
/** A list of the best of these in one city: "Top museums in London". */
export type TopList = { id: string; name: string; slug: string; total: number; cityId: string };

export type PartKind = "continent" | "country" | "state" | "city" | "type";
/** A part as something to filter by, with how many things it has. inside: the country of a city, when it was searched for.
 *  own: what following a type is called; without it that type only filters.
 *  called: its name as a list, also when it can't be followed ("Tennis Grand Slam"). */
export type PartItem = { id: string; name: string; kind: PartKind; members: number; inside?: string | null; fact?: string; own?: string | null; called?: string | null };
/** The types of a list: per fact how many things say something, and how many say each. all: on the whole list, also when you look at one place. */
export type FactParts = { /** 0 on a catalogue. */ total: number; facts: { key: string; known: number; /** On a catalogue: known for less than half of it. */ thin?: boolean; values: { id: string; value: string; name: string; members: number; all: number; own: string | null; called?: string | null; /** The address of the list this type is by itself: that list is shown, not the type. */ list?: string | null }[] }[] };
const TITLE: Record<string, string> = { make: "Make", group: "Series", distance: "Distance", michelin: "Stars", music: "Music", ski_areas: "Ski area", from: "Country", serves: "Type of food" };
/** Answers with an order of their own: most stars first. */
const STARS = ["3 stars", "2 stars", "1 star", "Bib Gourmand", "Had a star"];
/** Not every thing has one, so what has none isn’t unknown: many ski resorts stand by themselves. */
export const someHaveNone = (key: string) => key === "ski_areas";
/** What the types of a fact are called together: "Make", "Series", or just "Type". */
export const factTitle = (key: string) => TITLE[key] ?? "Type";
/** The longest list first; distances from short to long, stars from most to least. */
const inOrder = <V extends { name: string }>(key: string, values: V[]): V[] => {
  const order = key === "distance" ? ALL_DISTANCES : key === "michelin" ? STARS : null;
  return order ? [...values].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)) : values;
};
export const typeItems = (facts: FactParts | null): PartItem[] => (facts?.facts ?? []).flatMap((f) =>
  inOrder(f.key, f.values).filter((v) => !v.list).map((v) => ({ id: v.id, name: v.name, kind: "type" as const, members: v.members, fact: `${f.key}:${v.value}`, own: v.own, called: v.called ?? v.own })));
/** What a page of a list is narrowed to: one part, or a type in a place. It stands there as a list of its own. name: of that list.
 *  part: null when it can't be followed. can: it may be followed. on: you do. */
export type OnScreen = { name: string; done: number; total: number; /** Too large to keep track of ("Pop artists"): it doesn't say how large. */ large: boolean; part: (PartRef & { can: boolean; on: boolean }) | null };
/** What the filter pills of a list know: a few parts that fit you, the first level of all parts, and which kinds can be followed. */
export type PartChoices = { pills: PartItem[]; top: PartItem[]; kinds: string[]; /** 0 on a catalogue, which never says how large it is. */ total: number; chosen: PartItem | null };

export const partItems = (rows: unknown, kind?: PartKind): PartItem[] =>
  ((rows ?? []) as { entity_id: number; name: string; members: number; part_type?: string; inside?: string | null }[]).map((r) => ({
    id: String(r.entity_id), name: r.name, members: r.members, inside: r.inside ?? null,
    kind: kind ?? (r.part_type === "territory" ? "country" : r.part_type as PartKind),
  }));

/** How somebody followed a list, to put it back after Undo. */
export type Followed = { whole: boolean; position: number; way: Way | null; parts: string[] };
