import assert from "node:assert/strict";
import { test } from "node:test";
import { afterAsking, afterCode, clock, digits, parseSent, waitLeft } from "../src/lib/email-code.ts";

test("only the digits of what was typed or pasted", () => {
  assert.equal(digits("482 916"), "482916");
  assert.equal(digits("Your code: 482916."), "482916");
  assert.equal(digits("4829167"), "482916");
});
test("after a wrong code the next digit starts a new one, and taking one off corrects it", () => {
  assert.equal(digits("4829161", true), "1");
  assert.equal(digits("482916123456", true), "123456");
  assert.equal(digits("48291", true), "48291");
});
test("asked twice within a minute: the first email is on its way", () => {
  const r = afterAsking({ status: 429, message: "For security purposes, you can only request this after 56 seconds." }, "a@b.c", 100_000);
  assert.ok("sent" in r);
  assert.equal(waitLeft(r.sent, 100_000), 56);
  assert.equal(waitLeft(r.sent, 200_000), 0);
});
test("what really failed says so", () => {
  assert.ok("says" in afterAsking({ status: 429, message: "email rate limit exceeded" }, "a@b.c", 0));
  assert.ok("says" in afterAsking({}, "a@b.c", 0));
  assert.equal(afterCode({ status: 403 }).wrong, true);
  assert.equal(afterCode({ status: 429 }).wrong, false);
  assert.equal(afterCode({}).wrong, false);
});
test("the countdown, and nothing from a broken note", () => {
  assert.equal(clock(48), "0:48");
  assert.equal(clock(60), "1:00");
  assert.equal(parseSent("{"), null);
  assert.equal(parseSent('{"email":1}'), null);
});
