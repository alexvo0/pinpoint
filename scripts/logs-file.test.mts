import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { logsFile, type ExportedLog } from "../src/lib/logs-file.ts";

const log = (over: Partial<ExportedLog>): ExportedLog => ({
  id: "1", name: "Louvre", category: "Museum", city: "Paris", countries: ["France"], address: null, lat: null, lng: null, status: "logged",
  day: "2024-05-01", prec: "month", rating: 9, note: null, review: null, mode: null, amount: null, currency: null, fields: {}, visibility: "friends",
  created: "2026-12-23T08:00:00Z", with: null, photos: 0, ...over,
});
const sheet = (logs: ExportedLog[]) => strFromU8(unzipSync(logsFile(logs, { stand: "Stand or seat" }))["xl/worksheets/sheet1.xml"]);
const cells = (xml: string) => [...xml.matchAll(/<row>([\s\S]*?)<\/row>/g)].map((r) =>
  [...r[1].matchAll(/<c\/>|<c[^>]*>(?:<v>|<is><t[^>]*>)([\s\S]*?)<\/(?:v|t)>[\s\S]*?<\/c>/g)].map((c) => c[1] ?? ""));

test("a log becomes a row, a date is as exact as it was given", () => {
  const [head, row] = cells(sheet([log({})]));
  const of = (k: string) => row[head.indexOf(k)];
  assert.deepEqual([of("Name"), of("Country"), of("When"), of("Stars"), of("Status"), of("Who sees it")], ["Louvre", "France", "2024-05", "4.5", "Done", "Friends"]);
});

test("empty columns stay out, details of a category get their own", () => {
  const [head, , two] = cells(sheet([log({}), log({ id: "2", fields: { stand: "Row 4" }, status: "wishlisted", day: null, prec: "unknown" })]));
  assert.ok(!head.includes("Note") && !head.includes("Latitude"));
  assert.equal(two[head.indexOf("Stand or seat")], "Row 4");
  assert.equal(two[head.indexOf("When")], "");
  assert.equal(two[head.indexOf("Status")], "For later");
});

test("a note is text, never a formula or markup", () => {
  const xml = sheet([log({ note: "=1+1 <b>&\u0001\u{1F600}" })]);
  assert.ok(xml.includes("=1+1 &lt;b&gt;&amp;\u{1F600}</t>") && !xml.includes("<f>"));
});

test("nothing logged gives a file with only the headings", () => assert.equal(cells(sheet([])).length, 1));

test("ratings go along the way somebody sees them", () => {
  const [head, row] = cells(strFromU8(unzipSync(logsFile([log({})], {}, 10))["xl/worksheets/sheet1.xml"]));
  assert.equal(row[head.indexOf("Rating out of 10")], "9");
});
