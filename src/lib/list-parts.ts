/** A part of a list: a continent, country, US state or city, or a type. Code is the flag of a country.
 *  Only a type has these two. fact: how the address says it ("make:ferrari"); own: its name without the list ("Ferrari cars"). */
export type PartRef = { id: string; name: string; code: string | null; fact?: string | null; own?: string | null };
/** A line below a list on Home: one of its parts, with your own count. */
export type PartCount = PartRef & { done: number; total: number };

/** The name of a list as you follow it: "McDonald's, Amsterdam" or "Ferrari cars" when that is all you follow of it. */
export const followedName = (name: string, parts?: Pick<PartRef, "name" | "own">[] | null) =>
  !parts?.length ? name : parts.length === 1 && parts[0].own ? parts[0].own
    : `${name}, ${parts.length < 3 ? parts.map((p) => p.name).join(" and ") : `${parts.length} parts`}`;

/** What the address calls a part: a type by what it says, a place by its number. A type is the one with a colon. */
export const partKey = (p: Pick<PartRef, "id" | "fact">) => p.fact ?? p.id;
/** That part in the address, as one pair for the query. */
export const partQuery = (key: string): { fact: string } | { part: string } => (key.includes(":") ? { fact: key } : { part: key });
/** A type in the address: the attribute and its answer. */
export const FACT = /^[a-z_]{1,30}:[^:]{1,60}$/;
/** The address of a list, or of one part of it. */
export const listHref = (slug: string, part?: Pick<PartRef, "id" | "fact"> | null) => `/l/${slug}${part ? `?${new URLSearchParams(partQuery(partKey(part)))}` : ""}`;

/** What the panel that asks what you follow shows. `mode`: what Follow does on this list, see list_follow_mode() in the database. */
export type FollowChoices = {
  mode: "whole" | "both" | "part"; total: number; followed: boolean; whole: boolean;
  parts: FollowPart[];
};
/** on: you follow it. near: where you are or logged most. */
export type FollowPart = PartRef & { total: number; on: boolean; near: boolean };

/** A part needs this many things to be followed by itself. The database says the same (list_follow_parts()). */
export const PART_MIN = 10;
/** Whether somebody can follow this part: `allowed` is what its list lets them follow. A state counts as a country. */
export const canFollowPart = (allowed: "all" | string[] | null | undefined, kind: string, members: number, whole: number) =>
  !!allowed && members >= PART_MIN && members < whole && (allowed === "all" || allowed.includes(kind === "state" || kind === "territory" ? "country" : kind));

export type PartKind = "continent" | "country" | "state" | "city" | "type";
/** A part as something to filter by, with how many things it has. inside: the country of a city, when it was searched for.
 *  own: what following a type is called; without it that type only filters. */
export type PartItem = { id: string; name: string; kind: PartKind; members: number; inside?: string | null; fact?: string; own?: string | null };
/** The types of a list: per fact how many things say something, and how many say each. all: on the whole list, also when you look at one place. */
export type FactParts = { total: number; facts: { key: string; known: number; values: { id: string; value: string; name: string; members: number; all: number; own: string | null }[] }[] };
const TITLE: Record<string, string> = { make: "Make", group: "Series" };
/** What the types of a fact are called together: "Make", "Series", or just "Type". */
export const factTitle = (key: string) => TITLE[key] ?? "Type";
export const typeItems = (facts: FactParts | null): PartItem[] => (facts?.facts ?? []).flatMap((f) =>
  f.values.map((v) => ({ id: v.id, name: v.name, kind: "type" as const, members: v.members, fact: `${f.key}:${v.value}`, own: v.own })));
/** The one part a page is about, for the Follow button. can: it may be followed. on: you do. */
export type OnScreen = PartRef & { can: boolean; on: boolean };
/** What the filter pills of a list know: a few parts that fit you, the first level of all parts, and which kinds can be followed. */
export type PartChoices = { pills: PartItem[]; top: PartItem[]; kinds: string[]; total: number; chosen: PartItem | null };

export const partItems = (rows: unknown, kind?: PartKind): PartItem[] =>
  ((rows ?? []) as { entity_id: number; name: string; members: number; part_type?: string; inside?: string | null }[]).map((r) => ({
    id: String(r.entity_id), name: r.name, members: r.members, inside: r.inside ?? null,
    kind: kind ?? (r.part_type === "territory" ? "country" : r.part_type as PartKind),
  }));
