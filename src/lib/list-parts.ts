/** A part of a list: a continent, country, US state or city. Code is the flag of a country. */
export type PartRef = { id: string; name: string; code: string | null };
/** A line below a list on Home: one of its parts, with your own count. */
export type PartCount = PartRef & { done: number; total: number };

/** The name of a list as you follow it: "McDonald's, Amsterdam" when that is all you follow of it. */
export const followedName = (name: string, parts?: string[] | null) =>
  !parts?.length ? name : `${name}, ${parts.length < 3 ? parts.join(" and ") : `${parts.length} parts`}`;

/** The address of a list, or of one part of it. */
export const listHref = (slug: string, partId?: string | null) => `/l/${slug}${partId ? `?part=${partId}` : ""}`;

/** What the panel that asks what you follow shows. `mode`: what Follow does on this list, see list_follow_mode() in the database. */
export type FollowChoices = {
  mode: "whole" | "both" | "part"; total: number; followed: boolean; whole: boolean;
  parts: FollowPart[];
};
/** on: you follow it. near: where you are or logged most. */
export type FollowPart = PartRef & { total: number; on: boolean; near: boolean };

export type PartKind = "continent" | "country" | "state" | "city";
/** A part as something to filter by, with how many things it has. inside: the country of a city, when it was searched for. */
export type PartItem = { id: string; name: string; kind: PartKind; members: number; inside?: string | null };
/** What the filter pills of a list know: a few parts that fit you, the first level of all parts, and which kinds can be followed. */
export type PartChoices = { pills: PartItem[]; top: PartItem[]; kinds: string[]; total: number; chosen: PartItem | null };

export const partItems = (rows: unknown, kind?: PartKind): PartItem[] =>
  ((rows ?? []) as { entity_id: number; name: string; members: number; part_type?: string; inside?: string | null }[]).map((r) => ({
    id: String(r.entity_id), name: r.name, members: r.members, inside: r.inside ?? null,
    kind: kind ?? (r.part_type === "territory" ? "country" : r.part_type as PartKind),
  }));
