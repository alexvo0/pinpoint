import assert from "node:assert/strict";
import { test } from "node:test";
import { isPick, sameTopic, sortOut, type OurList } from "../src/lib/import-goes.ts";
import { kindsOf, mergesTo, rowsOf, share, type MergeThing } from "../src/lib/merge-plan.ts";
import { fitOf, type NameMatch } from "../src/lib/own-lists.ts";

const ours = (name: string, type: string, more: Partial<OurList> = {}): OurList => ({ id: name, name, slug: name, type, n: 0, size: 0, all: true, takes: true, ...more });
const LISTS = [ours("Musicals", "musical"), ours("Plays", "play"), ours("Museums", "museum"), ours("Countries", "country", { all: false, takes: false })];
const ON: Record<string, string[]> = { Musicals: ["hamilton", "six", "lion"], Plays: ["hamlet"], Museums: ["louvre"], Countries: ["fr"] };
const thing = (id: string, type: string, name = id): MergeThing => ({ id, name, type }), typed = (name: string, type = "other"): MergeThing => ({ id: `my ${name}`, name, type, mine: true });
const FOUND: NameMatch[] = [{ name: "Lion King", exact: null, like: [{ id: "lion", name: "The Lion King", type: "musical", country: null }] }, { name: "Hamlet", exact: [{ id: "hamlet", name: "Hamlet", type: "play", country: null }], like: null }];

/** Where each thing ends up, by the name of the list, or "stays". */
function plan(name: string, things: MergeThing[], to?: string) {
  const rows = rowsOf(things, FOUND), types = to ? [LISTS.find((l) => l.id === to)!.type] : kindsOf(name, rows), all = LISTS.map((l) => ({ ...l, n: rows.filter((r) => r.exact?.some((x) => ON[l.id].includes(x.id))).length }));
  if (!types) return null;
  const sorted = sortOut(rows.filter((_, i) => things[i].mine), fitOf(rows, types, null)), goes = to ? { list: LISTS.find((l) => l.id === to)!, also: [] } : mergesTo(all, types, things.length);
  if (!goes) return null;
  const { into, stay } = share({ name, things }, sorted, ON, goes, all, {});
  return Object.fromEntries([...into.flatMap((x) => x.items.map((i) => [i.mine, x.list.id + (i.id && i.id !== i.mine ? ` as ${i.id}` : "")])), ...stay.map((t) => [t.id, "stays"])]);
}

test("musicals and plays each go to their own list, and dinner stays", () => {
  assert.deepEqual(plan("Theatre nights", [thing("hamilton", "musical"), thing("six", "musical"), thing("hamlet", "play"), typed("Lion King"), typed("Waitress", "musical"), typed("Dinner")]),
    { hamilton: "Musicals", six: "Musicals", hamlet: "Plays", "my Lion King": "Musicals as lion", "my Waitress": "Musicals", "my Dinner": "stays" });
});
test("a play they typed on a list of musicals goes to Plays", () => {
  assert.equal(plan("Musicals I've seen", [thing("hamilton", "musical"), thing("six", "musical"), typed("Hamlet", "musical")])!["my Hamlet"], "Plays as hamlet");
});
test("the name of the list says what an unknown name is", () => {
  assert.equal(plan("Musicals I've seen", [thing("hamilton", "musical"), typed("Our school show")])!["my Our school show"], "Musicals");
});
test("Countries only gets what is on it", () => {
  assert.deepEqual(plan("Been", [thing("fr", "country"), typed("Narnia", "country")], "Countries"), { fr: "Countries", "my Narnia": "stays" });
});
test("something of ours that is on no list there stays", () => {
  assert.deepEqual(plan("Out", [thing("hamilton", "musical"), thing("six", "musical"), thing("cats", "musical"), thing("louvre", "museum")]), { hamilton: "Musicals", six: "Musicals", cats: "stays", louvre: "Museums" });
});
test("only your own words: nothing fits, so you pick a list", () => assert.equal(plan("Birds", [typed("Kingfisher"), typed("Robin")]), null));
test("favourites and trips are never offered to merge", () => {
  for (const name of ["Best musicals", "Top 10 shows", "My favourite museums", "Trips", "Bucket list"]) assert.equal(isPick(name), true, name);
  for (const name of ["Theatre nights", "Musicals", "Shows with Mum"]) assert.equal(isPick(name), false, name);
});
test("only a list that says nothing more than what it is of is offered to merge", () => {
  const ours: Record<string, [string, string[]]> = { musicals: ["musical", ["Musicals", "Musicals", "Theatre"]], museums: ["museum", ["Museums", "Museums", "Museums"]], sites: ["whs", ["World Heritage", "World Heritage Sites"]] };
  for (const [name, of] of [["Musicals", "musicals"], ["Theatre", "musicals"], ["Theatre nights", "musicals"], ["Musicals I\u2019ve seen", "musicals"], ["My museums", "museums"], ["Museums visited", "museums"], ["World Heritage Sites", "sites"]]) assert.equal(sameTopic(name, ...ours[of]), true, name);
  for (const [name, of] of [["Amsterdam on a rainy day", "museums"], ["Amsterdam", "museums"], ["Shows with Mum", "musicals"], ["Small museums", "museums"], ["Museums for kids", "museums"], ["Best musicals", "musicals"], ["Concerts", "museums"]]) assert.equal(sameTopic(name, ...ours[of]), false, name);
});
