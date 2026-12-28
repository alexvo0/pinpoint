import assert from "node:assert/strict";
import test from "node:test";
import { dayTitle, diaryDays } from "../src/lib/diary-days.ts";
import type { DiaryRow } from "../src/lib/profile.ts";

const TODAY = "2026-12-28";
let id = 0;
const row = (type: string, day: string | null, prec: DiaryRow["prec"], shortDate: string | null): DiaryRow => ({
  id: String(++id), entityId: "1", name: `${type} ${id}`, slug: "x", type, day, prec, year: day ? Number(day.slice(0, 4)) : null, shortDate,
  date: day ? [shortDate, day.slice(0, 4)].filter(Boolean).join(" ") : null, place: null, rating: null, private: false,
});

test("a day has the name somebody would give it", () => {
  const title = (...a: Parameters<typeof row>) => dayTitle(row(...a), TODAY);
  assert.equal(title("film", "2026-12-28", "day", "28 December"), "Today");
  assert.equal(title("film", "2026-12-27", "day", "27 December"), "Yesterday");
  assert.equal(title("film", "2026-12-26", "day", "26 December"), "Saturday 26 December");
  assert.equal(title("film", "2026-12-12", "day", "12 December"), "12 December");
  assert.equal(title("film", "2026-11-01", "month", "November"), "November");
  assert.equal(title("film", "2024-05-03", "day", "3 May"), "3 May 2024");
  assert.equal(title("film", "2019-01-01", "year", null), "2019");
  assert.equal(title("film", null, "unknown", null), "Without a date");
});

test("three of one kind on a day are one line, two are not, and six lines is all", () => {
  const day = (type: string, d: number) => row(type, `2026-12-${d}`, "day", `${d} December`);
  const got = diaryDays([...Array.from({ length: 12 }, () => day("mcdonalds", 12)), day("film", 12), day("film", 12), ...Array.from({ length: 9 }, (_, i) => day(`k${i}`, 11))], TODAY);
  assert.deepEqual(got.map((d) => [d.title, d.lines.map((l) => l.rows.length)]), [["12 December", [12, 1, 1]], ["11 December", [1, 1, 1]]]);
});
