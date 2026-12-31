import assert from "node:assert/strict";
import { test } from "node:test";
import { answersFor, answerText, answerValue, askedOn, type SetAnswers } from "../src/lib/answers.ts";
import { aboutFor } from "../src/lib/about.ts";
import { oneAnswer } from "./import/one-answer.mts";

const KARTS = ["Indoor", "Outdoor", "Both"], ALL: SetAnswers = {
  karting_track: [{ key: "setting", kind: "pick", asked: true, answers: KARTS }],
  event: [{ key: "usual_month", kind: "pick", asked: false, answers: ["May"] }],
  tennis_tournament: [{ key: "level", kind: "pick", asked: true, answers: ["Grand Slam", "1000"] }],
  airport: [{ key: "iata", kind: "text", asked: true, answers: null }],
};

test("both is each of the others, and reads as one word again", () => {
  assert.deepEqual(answerValue("Both", KARTS), ["Indoor", "Outdoor"]);
  assert.equal(answerText(["Indoor", "Outdoor"], KARTS), "Both");
  assert.equal(answerText("indoor", KARTS), "Indoor");
  assert.equal(answerText("War", ["Military"]), "War");
  assert.equal(answerValue(" ", KARTS), null);
  assert.deepEqual(aboutFor("karting_track", { setting: ["Indoor", "Outdoor"], karts: "Electric" }, "K1").slice(0, 2).map((r) => [r.label, r.value]), [["Indoor or outdoor", "Both"], ["Karts", "Electric"]]);
});

test("a form asks what belongs to the kind and to the category of the list", () => {
  assert.deepEqual(askedOn(ALL, "karting_track", null).map((d) => d.label), ["Indoor or outdoor"]);
  assert.deepEqual(askedOn(ALL, "event", "running"), []);
  assert.deepEqual(askedOn(ALL, "event", "tennis_tournament").map((d) => d.label), ["Level"]);
  assert.deepEqual(answersFor(ALL, "event", "a.level"), ["Grand Slam", "1000"]);
  assert.equal(answersFor(ALL, "airport", "a.iata"), null);
});

test("a source's word for a kind of museum becomes ours", () => {
  assert.deepEqual(oneAnswer({ museum_type: "War", area: "Soho" }), { museum_type: "Military", area: "Soho" });
  assert.deepEqual(oneAnswer({ museum_type: "Chocolate" }), {});
  assert.deepEqual(oneAnswer({ museum_type: "Street art" }), { museum_type: "Street art" });
});
