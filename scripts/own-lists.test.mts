import assert from "node:assert/strict";
import { test } from "node:test";
import { askLine, asksOf, autoPick, fitOf, guessCategory, pickVenue, sameWords, sortOf, splitNames, type CategoryOption, type Found, type NameMatch } from "../src/lib/own-lists.ts";

const opt = (key: string, under: string | null = null): CategoryOption => ({ key, name: key, under, asks: [], themes: [] });
const options = [opt("country"), opt("city"), opt("restaurant"), opt("mcdonalds", "restaurant"), opt("other")];

test("pasted names lose bullets and numbers, and double lines", () => {
  assert.deepEqual(splitNames("1. Rome\n- Paris\r\n• Oslo\n\nRome\n1984\n24 Hours"), ["Rome", "Paris", "Oslo", "1984", "24 Hours"]);
});
test("the category most things share, else something else", () => {
  assert.equal(guessCategory([], options), "other");
  assert.equal(guessCategory(["country", "country", "city"], options), "country");
  assert.equal(guessCategory(["country", "city", "restaurant"], options), "other");
  assert.equal(guessCategory(["mcdonalds", "mcdonalds"], options), "mcdonalds");
  assert.equal(guessCategory(["mcdonalds", "restaurant"], options), "restaurant");
  assert.equal(guessCategory(["whs_component"], options), "other");
});
const at = (id: string, type: string, country: string | null = null): Found => ({ id, name: "x", type, country });
const row = (name: string, ...exact: Found[]): NameMatch => ({ name, exact: exact.length ? exact : null, like: null });
const picks = (rows: NameMatch[], list: string, category: string | null = null, country: string | null = null) => { const fit = fitOf(rows, sortOf(list, category), country); return rows.map((r) => autoPick(r, fit)); };
test("a pasted name becomes a thing of ours only when that fits the list", () => {
  // Birds: one is a city somewhere, one a film. Nothing is linked and nothing is asked.
  assert.deepEqual(picks([row("Kingfisher", at("1", "city", "US")), row("Robin", at("2", "artist")), row("Puffin"), row("Osprey", at("3", "city", "US"))], "Birds I saw"), ["new", "new", "new", "new"]);
  // One name and no word that says what it is of.
  assert.deepEqual(picks([row("Blue Train", at("1", "rail_journey"))], "Records I own"), ["new"]);
  // The name of the list says it, so one name is enough, and another kind is only words.
  assert.deepEqual(picks([row("NEMO", at("1", "film"), at("2", "artist")), row("Foam", at("3", "museum", "NL"))], "Museums in Amsterdam", null, "NL"), ["new", "3"]);
  // Of the right kind but in another country: asked.
  assert.deepEqual(picks([row("Hermitage", at("1", "museum", "RU"))], "Museums in Amsterdam", null, "NL"), [null]);
  assert.deepEqual(picks([row("Hermitage", at("1", "museum", "RU"))], "Museums"), ["1"]);
});
test("without a word in the name more than half of the names decide", () => {
  const cities = [row("Rome", at("1", "city", "IT")), row("Paris", at("2", "city", "FR"), at("3", "city", "US")), row("Lagos", at("4", "city", "NG")), row("Faro")];
  assert.deepEqual(picks(cities, "Been"), ["1", null, "4", "new"]);
  assert.deepEqual(picks(cities.slice(0, 2), "Been"), ["new", "new"]);
  // Where most are helps to choose, and rules nothing out.
  const pt = [row("Porto", at("1", "city", "PT")), row("Faro", at("2", "city", "PT")), row("Lagos", at("3", "city", "NG"), at("4", "city", "PT")), row("Seville", at("5", "city", "ES"))];
  assert.deepEqual(picks(pt, "Been"), ["1", "2", "4", "5"]);
  assert.deepEqual(picks([{ name: "Lisbon", exact: null, like: [{ ...at("9", "city", "PT"), name: "Lisbon Oriente" }] }], "Cities"), [null]);
});
test("the best known city of a name, and only names that are nearly the same", () => {
  const c = (id: string, country: string, known: number | null) => ({ ...at(id, "city", country), known });
  assert.deepEqual(picks([row("Paris", c("1", "FR", 1), c("2", "US", 2403), c("3", "US", null)), row("Cambridge", c("4", "GB", 312), c("5", "US", 732))], "Cities"), ["1", null]);
  const like = (name: string, found: string, type: string): NameMatch => ({ name, exact: null, like: [{ ...at("9", type), name: found }] });
  assert.deepEqual(picks([like("White Label", "McDonald's White Lake", "mcdonalds")], "Coffee to try"), ["new"]);
  assert.deepEqual(picks([like("NEMO", "NEMO Science Museum", "museum"), like("Rijksmusem", "Rijksmuseum", "museum")], "Museums"), [null, "9"]);
});
test("what the name of a list says is on it", () => {
  assert.deepEqual(sortOf("Pizza places in Rome", null), ["restaurant", "mcdonalds", "pub"]);
  assert.equal(sortOf("Places I've been", "other"), "places");
  assert.equal(sortOf("Whiskies", null), null);
  assert.deepEqual(sortOf("Castles of Wales", null, [["castle", ["Castle", "castles"]]]), ["castle"]);
  assert.deepEqual(sortOf("Been", "country"), ["country", "territory"]);
});

test("clearly the same needs no question, two that can be it do (Alex, 29 Dec 2026)", () => {
  for (const [a, b] of [["Book of Mornon", "The Book of Mormon"], ["Lion King", "The Lion King"], ["Phantom of the Opera", "The Phantom of the Opera"], ["Guys & Dolls", "Guys and Dolls"], ["Rijksmusem", "Rijksmuseum"]]) assert.ok(sameWords(a, b), a);
  for (const [a, b] of [["Austrian Grand Prix", "Australian Grand Prix"], ["Slaughterhouse 5", "Slaughterhouse 6"], ["Alien", "Aliens"], ["NEMO", "NEMO Science Museum"], ["Opera", "The Phantom of the Opera"], ["White Label", "White Lake"]]) assert.ok(!sameWords(a, b), a);
  const m = (id: string, name: string, type = "musical", country: string | null = null): Found => ({ id, name, type, country });
  const like = (name: string, ...all: Found[]): NameMatch => ({ name, exact: null, like: all });
  assert.deepEqual(picks([like("Book of Mormon", m("1", "The Book of Mormon"), m("2", "The Book of Mormon", "book"))], "Musicals"), ["1"]);
  assert.deepEqual(picks([like("Lion King", m("1", "The Lion King"), m("2", "Lion King, The"))], "Musicals"), ["1"]);
  assert.deepEqual(picks([like("Lion King", m("1", "The Lion King"), m("2", "A Lion King"))], "Musicals"), [null]);
  assert.deepEqual(picks([like("Phantom", m("1", "The Phantom of the Opera"))], "Musicals"), [null]);
  // The film has "Lion King" as another name. On a list of films it is that one.
  const both: NameMatch = { name: "Lion King", exact: [m("9", "The Lion King", "film")], like: [m("1", "The Lion King"), m("9", "The Lion King", "film")] };
  assert.deepEqual([picks([both], "Musicals"), picks([both], "Films")], [["1"], ["9"]]);
  assert.deepEqual(picks([{ ...both, like: null }], "Musicals"), ["new"]);
  assert.deepEqual(picks([{ name: "The Mousetrap", exact: [m("2", "The Mousetrap", "play")], like: null }], "Musicals"), ["2"]);
});
test("a theatre is the one in that city, however it was typed", () => {
  const f = (id: string, name: string) => ({ id, name, city: "London", type: "stadium" });
  const at = (name: string, ...found: ReturnType<typeof f>[]) => pickVenue({ name, city: "London", found })?.id ?? null;
  assert.equal(at("Victoria Palace Theathre", f("1", "Victoria Palace Theatre"), f("2", "Apollo Victoria Theatre")), "1");
  assert.equal(at("The Bridge Theathre", f("1", "Bridge Theatre")), "1");
  assert.equal(at("Circustheather", f("1", "Circustheater")), "1");
  assert.equal(at("Carré", f("1", "Carré Theatre")), "1");
  assert.equal(at("Adelphi Theatre", f("1", "Little Theatre in the Adelphi"), f("2", "Adelphi Theatre"), f("3", "Theatre Royal Adelphi")), "2");
  assert.equal(at("Lyric Theatre", f("1", "Lyric Theatre"), f("2", "Lyric Theatre")), null);
  assert.equal(at("Lyric Theatre", { ...f("1", "Lyric Theatre"), shows: true } as never, f("2", "Lyric Theatre")), "1");
  assert.equal(at("Queens Theatre", { ...f("1", "Sondheim Theatre"), also: ["Queen's Theatre"] } as never), "1");
  assert.equal(pickVenue({ name: "Theatre", city: "London", found: [f("1", "Bridge Theatre")] }), null);
  assert.equal(pickVenue({ name: "Carré", found: [f("1", "Carré Theatre")] }), null);
});

test("a landmark doesn't ask who you saw in a list you make, a festival and a stadium do", () => {
  const of = (key: string, ...asks: string[]) => askLine({ key, name: key, under: null, asks: asksOf(key, asks.map((k) => ({ key: k, label: k, first: true }))), themes: [] }, []);
  assert.equal(of("wonder", "acts", "saw"), null);
  assert.equal(of("festival", "acts"), "Add date and who you saw");
  assert.equal(of("stadium", "acts", "saw"), "Add date and who you saw");
});
