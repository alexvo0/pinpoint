import assert from "node:assert/strict";
import { test } from "node:test";
import { firstAnswer, toSend } from "../src/lib/name-answers.ts";
import { readFound, type Entity } from "../src/lib/name-found.ts";
import type { NewName } from "../src/lib/admin-types.ts";

const claim = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } }), day = (y: number) => ({ mainsnak: { datavalue: { value: { time: `+${y}-01-01T00:00:00Z`, precision: 9 } } } });
const entity = (id: string, name: string, claims: Entity["claims"], more: Entity["labels"] = {}): Entity => ({ id, labels: { en: { value: name }, ...more }, claims });

test("a musical is found among films and plays, with the year of its first night", () => {
  const all = [entity("Q1", "Waitress", { P31: [claim("Q11424")], P577: [day(2007)] }), entity("Q2", "Waitress", { P31: [claim("Q58483083")], P7937: [claim("Q2743")], P1191: [day(2016), day(2015)] })];
  assert.deepEqual(readFound(all, "waitress", "musical", 2026), { qid: "Q2", type: "musical", name: "Waitress", year: 2015 });
  assert.equal(readFound(all, "Waitress", "film", 2026)?.qid, "Q1");
  assert.equal(readFound(all, "Waitress", "book", 2026), null);
});
test("a play in a file of musicals is found as a play", () => {
  assert.deepEqual(readFound([entity("Q3", "The Lehman Trilogy", { P31: [claim("Q25379")], P571: [day(2013)] })], "The Lehman Trilogy", "musical", 2026), { qid: "Q3", type: "play", name: "The Lehman Trilogy", year: 2013 });
});
test("its real name only when that was meant: a Dutch title stays Dutch", () => {
  const dutch = entity("Q4", "Soldier of Orange", { P31: [claim("Q2743")] }, { nl: { value: "Soldaat van Oranje" } });
  assert.equal(readFound([dutch], "soldaat van oranje", "musical", 2026)?.name, "Soldaat van Oranje");
  assert.equal(readFound([entity("Q5", "The Band\u2019s Visit", { P31: [claim("Q2743")] })], "The Bands Visit", "musical", 2026)?.name, "The Band\u2019s Visit");
  assert.equal(readFound([entity("Q6", "Something else", { P31: [claim("Q2743")] })], "Phantom", "musical", 2026)?.name, undefined);
});
test("a singer is an artist, an actor isn't", () => {
  assert.equal(readFound([entity("Q7", "Froukje", { P31: [claim("Q5")], P106: [claim("Q177220")] })], "Froukje", "artist", 2026)?.type, "artist");
  assert.equal(readFound([entity("Q8", "Froukje", { P31: [claim("Q5")], P106: [claim("Q33999")] })], "Froukje", "artist", 2026), null);
});

const name = (n: string, more: Partial<NewName> = {}): NewName => ({ list: "Musicals", list_id: "1", type: "musical", name: n, people: 1, things: ["9"], looked: true, found: null, same: [], ...more });
const PLAYS = [{ id: "2", name: "Plays", type: "play" }];
test("the answers that are filled in", () => {
  const found = (type: string) => ({ qid: "Q1", type, year: 2015 }), rouge = { id: "5", name: "Moulin Rouge!", type: "musical", sure: false };
  assert.deepEqual(firstAnswer(name("Waitress", { found: found("musical") }), PLAYS), { answer: "add" });
  assert.deepEqual(firstAnswer(name("The Lehman Trilogy", { found: found("play") }), PLAYS), { answer: "move", into: PLAYS[0] });
  assert.equal(firstAnswer(name("The Lehman Trilogy", { found: found("play") }), []), null);
  assert.deepEqual(firstAnswer(name("Moulin Rouge London", { same: [rouge] }), PLAYS), { answer: "have", into: rouge });
  assert.equal(firstAnswer(name("Dinner show Rob", { same: [rouge] }), PLAYS), null);
  assert.equal(firstAnswer(name("Moulin Rouge London", { looked: false, same: [rouge] }), PLAYS), null);
  assert.deepEqual(toSend(name("Waitress", { found: found("musical") }), { answer: "leave" }), { list: "1", things: ["9"], answer: "leave" });
});
