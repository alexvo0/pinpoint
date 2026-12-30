import assert from "node:assert/strict";
import { test } from "node:test";
import { inApp, wayOut } from "../src/lib/open-ticks.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36";
const URL = "https://example.com/l/films?save=1&t=1.2&go=1";

test("the browser of another app opens the page in the one of the phone", () => {
  assert.equal(wayOut(`${IPHONE} Instagram 400.0`, URL), "instagram://extbrowser/?url=https%3A%2F%2Fexample.com%2Fl%2Ffilms%3Fsave%3D1%26t%3D1.2%26go%3D1");
  assert.equal(wayOut(`${IPHONE} Barcelona 400.0`, URL), "barcelona://extbrowser/?url=https%3A%2F%2Fexample.com%2Fl%2Ffilms%3Fsave%3D1%26t%3D1.2%26go%3D1");
  assert.equal(wayOut(`${IPHONE} [FBAN/FBIOS]`, URL), "x-safari-https://example.com/l/films?save=1&t=1.2&go=1");
  assert.equal(wayOut(`${IPHONE} BytedanceWebview`, URL), null);
  assert.equal(wayOut(`${ANDROID} Instagram 400.0`, URL), "intent://example.com/l/films?save=1&t=1.2&go=1#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end");
});

test("Safari itself is no browser of another app", () => {
  assert.ok(inApp(`${IPHONE} Instagram 400.0`) && inApp(ANDROID));
  assert.ok(!inApp("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"));
});
