/** What my_list_points() sends. Each point is x, y, how many are ticked, how many there are. */
export type Points = { count: number; grouped: boolean; points: [number, number, number, number][] };

/**
 * Puts somebody's own ticks (my_ticked_points()) on the points that are the same for everybody.
 * A long list comes in groups, one per square; the size of the squares is worked out as in my_list_points().
 */
export function tickPoints(all: Points, ticked: [number, number][], max = 4000): Points {
  if (!ticked.length) return all;
  const size = all.grouped ? Math.max(1, Math.sqrt(all.count / max) * 4) : 0;
  const key = (x: number, y: number) => (size ? `${Math.floor(x / size)},${Math.floor(y / size)}` : `${x},${y}`);
  const mine = new Map<string, number>();
  for (const [x, y] of ticked) mine.set(key(x, y), (mine.get(key(x, y)) ?? 0) + 1);
  return { ...all, points: all.points.map(([x, y, , n]) => [x, y, Math.min(n, mine.get(key(x, y)) ?? 0), n]) };
}
