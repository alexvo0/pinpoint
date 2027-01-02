/** How somebody sees ratings: 5 is stars in half steps, 10 is points out of 10, half points too. A rating itself is always 1 to 10, in steps of a half. */
export type OutOf = 5 | 10;

/** To the nearest half point, which is how it is kept. */
export const toHalf = (rating: number) => Math.min(10, Math.max(1, Math.round(rating * 2) / 2));
/** In stars there is no 8.5 out of 10: the nearest half star, so four and a half. */
export const inStars = (rating: number) => Math.round(rating) / 2;

export const ratingText = (rating: number, outOf: OutOf) => (outOf === 10 ? `${rating}/10` : String(inStars(rating)));
/** For a screen reader. */
export const ratingWords = (rating: number, outOf: OutOf) =>
  outOf === 10 ? `${rating} out of 10` : `${inStars(rating)} ${inStars(rating) === 1 ? "star" : "stars"}`;

/** Where a finger is on the row of stars, 0 to 10: what the stars fill up to while it slides. */
export const slideTo = (x: number, left: number, width: number) => Math.min(10, Math.max(0, ((x - left) / width) * 10));
/** What that gives once the finger lets go: the left half of a star is a half star. Never nothing. */
export const slideGives = (at: number) => Math.max(1, Math.ceil(at));
/** The first move of a finger on the stars, in pixels: clearly up or down scrolls the page, anything else is for the stars. */
export const scrollsPage = (dx: number, dy: number) => Math.hypot(dx, dy) >= 5 && Math.abs(dy) > 2 * Math.abs(dx);
/** Gone straight up or down from the stars: letting go there leaves the rating as it was. */
export const leftStars = (dx: number, dy: number) => Math.abs(dy) > 44 && Math.abs(dy) > 2 * Math.abs(dx);
