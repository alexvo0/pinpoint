import assert from "node:assert/strict";
import { test } from "node:test";
import { countedAs, countedUrl } from "../src/lib/visits.ts";

test("the visitor numbers hear the sort of page, never which one", () => {
  const as: Record<string, string | null> = {
    "/": "/", "/start": "/start", "/explore/": "/explore", "/privacy": "/privacy", "/terms": "/terms", "/l/my-secret-list": "/l/list", "/l/cars/make:ferrari": "/l/list/part",
    "/e/123/some-place": "/e/thing", "/e/123": "/e/thing", "/u/somebody": "/u/profile", "/somebody/l/europe-by-camper": "/profile/l/list",
    "/u/somebody/l/europe": "/profile/l/list", "/s/abc123": "/s/shared-list", "/i/abc123": "/i/invite", "/make/99": "/make/list",
    "/make/99/followers": "/make/list", "/something/new": "/other", "/settings/logs": "/other",
    "/admin": null, "/admin/lists/4": null, "/auth/callback": null,
  };
  for (const [path, want] of Object.entries(as)) assert.equal(countedAs(path), want, path);
});

test("nothing behind the question mark goes out", () => {
  assert.equal(countedUrl("https://a.com/explore?find=clinic#x"), "https://a.com/explore");
  assert.equal(countedUrl("https://a.com/somebody/l/trip?t=1.2&save=1"), "https://a.com/profile/l/list");
  assert.equal(countedUrl("https://a.com/auth/callback?code=x"), null);
  assert.equal(countedUrl("nonsense"), null);
});
