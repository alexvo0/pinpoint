import assert from "node:assert/strict";
import { test } from "node:test";
import { guessColumns, parseTable, rowsOf, rowsOfGeo } from "../src/lib/bring-in.ts";

const read = (text: string) => { const cells = parseTable(text); return rowsOf(cells, guessColumns(cells)); };

test("a Google Maps list: quotes, an empty line, a spot in the link", () => {
  assert.deepEqual(read('\uFEFFTitle,Note,URL,Tags,Comment\r\n,,,,\r\n"Café ""De Zon"", Utrecht",Nice,https://www.google.com/maps/place/x/data=!4m2,,\r\nPin,,"https://www.google.com/maps/search/52.1,5.3",,\r\n'),
    [{ name: 'Café "De Zon", Utrecht', note: "Nice" }, { name: "Pin", place: { lat: 52.1, lng: 5.3 } }]);
});
test("a sheet without headings: the column with the words is the name", () => {
  assert.deepEqual(read("1;Stelvio;IT\n2;Gavia;IT\n"), [{ name: "Stelvio" }, { name: "Gavia" }]);
});
test("Dutch headings and spots with a decimal comma", () => {
  assert.deepEqual(read("Naam;Breedtegraad;Lengtegraad;Adres\nKiosk;52,37;4,88;Dam 1\n"), [{ name: "Kiosk", place: { lat: 52.37, lng: 4.88, address: "Dam 1" } }]);
});
test("one column of names", () => assert.deepEqual(read("Stelvio\nGavia"), [{ name: "Stelvio" }, { name: "Gavia" }]));
test("starred places: 0, 0 is no spot", () => {
  const f = (at: number[], name: string) => ({ geometry: { coordinates: at }, properties: { location: { name, country_code: "NL" } } });
  assert.deepEqual(rowsOfGeo({ features: [f([0, 0], "A"), f([4.9, 52.3], "B")] }), [{ name: "A" }, { name: "B", place: { lat: 52.3, lng: 4.9, country: "NL" } }]);
});
