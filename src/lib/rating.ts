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
