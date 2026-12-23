/** A part of a list: a continent, country or city. Code is the flag of a country. */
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
