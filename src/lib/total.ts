// When a count shows a total ("58 of 197", with a ring) and when only the number ("22", in a thin line). Alex, 25 Dec 2026.

/** By itself a list or a part shows its total up to this many things. */
export const TOTAL_UP_TO = 100;

/** list: what its maker or the back-end chose. mine: what the person chose under Following. made: their own list. */
export type TotalRule = { list: boolean | null; mine: boolean | null; made: boolean };
export type Counted = { done: number; total: number; /** Something came after they finished it, and they still have all they had then: it keeps its badge (Alex, 30 Dec 2026). */ holds?: boolean };

/** What the list does by itself. A list you made with everything ticked is a list of things you did: nothing to finish, so no total. */
export const usualTotal = ({ done, total }: Counted, rule: TotalRule) =>
  rule.list ?? (total <= TOTAL_UP_TO && !(rule.made && total > 0 && done >= total));

export const showsTotal = (count: Counted, rule: TotalRule) => rule.mine ?? usualTotal(count, rule);

/** A list this short can be finished, so its progress is a badge in as many pieces (Alex, 29 Dec 2026). */
export const SHORT_UP_TO = 12;
export const isShort = (count: Counted, rule: TotalRule) => count.total > 1 && count.total <= SHORT_UP_TO && showsTotal(count, rule);

/** Everything done, on a list that shows a total: "Total beside the count" in the back-end says which can be finished, and only those have a badge (Alex, 30 Dec 2026). */
export const isFinished = (count: Counted, rule: TotalRule) =>
  count.total > 0 && (count.done >= count.total || !!count.holds) && showsTotal(count, rule);

/** The last few of a list you nearly have stand on top: when a tenth or less is left, and always the last one (Alex, 30 Dec 2026). */
export const isNearly = ({ done, total }: Counted) => total > 4 && done > 0 && done < total && total - done <= Math.max(1, Math.floor(total / 10));

const n = (v: number) => v.toLocaleString("en");
/** "58 of 197 visited", or "22 visited" without a total. */
export const doneText = (count: Counted, rule: TotalRule, word: string) => `${n(count.done)}${showsTotal(count, rule) ? ` of ${n(count.total)}` : ""} ${word}`;
