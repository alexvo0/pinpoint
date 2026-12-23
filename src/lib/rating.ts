/** How somebody sees ratings: 5 is stars in half steps, 10 is whole numbers. A rating itself is always 1 to 10. */
export type OutOf = 5 | 10;

export const ratingText = (rating: number, outOf: OutOf) => (outOf === 10 ? `${rating}/10` : String(rating / 2));
/** For a screen reader. */
export const ratingWords = (rating: number, outOf: OutOf) =>
  outOf === 10 ? `${rating} out of 10` : `${rating / 2} ${rating === 2 ? "star" : "stars"}`;
