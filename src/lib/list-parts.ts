/** A part of a list: a continent, country or city. Code is the flag of a country. */
export type PartRef = { id: string; name: string; code: string | null };
/** A line below a list on Home: one of its parts, with your own count. */
export type PartCount = PartRef & { done: number; total: number };

/** The address of a list, or of one part of it. */
export const listHref = (slug: string, partId?: string | null) => `/l/${slug}${partId ? `?part=${partId}` : ""}`;
