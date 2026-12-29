/** What my_list_points() sends. Each point is x, y, how many are ticked, how many there are; `grouped` when the list has over 4,000 places. */
export type Points = { count: number; grouped: boolean; points: [number, number, number, number][] };
/** Something of yours, from my_ticked_points(): x and y on the square of the still map, then lng, lat and its id. */
export type OwnPoint = [x: number, y: number, lng: number, lat: number, id: string];

/** Puts somebody's own ticks on the points that are the same for everybody. */
export function tickPoints(all: Points, ticked: OwnPoint[]): Points {
  if (!ticked.length) return all;
  const mine = new Map<string, number>();
  for (const [x, y] of ticked) mine.set(`${x},${y}`, (mine.get(`${x},${y}`) ?? 0) + 1);
  return { ...all, points: all.points.map(([x, y, , n]) => [x, y, Math.min(n, mine.get(`${x},${y}`) ?? 0), n]) };
}

/** Those closer together than `reach` as one, with how many: [x, y, how many]. */
export function together(points: [number, number][], reach: number): [number, number, number][] {
  const left = new Set(points), out: [number, number, number][] = [];
  for (const p of points) {
    if (!left.has(p)) continue;
    const near = [...left].filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= reach);
    near.forEach((q) => left.delete(q));
    out.push([near.reduce((n, q) => n + q[0], 0) / near.length, near.reduce((n, q) => n + q[1], 0) / near.length, near.length]);
  }
  return out;
}
