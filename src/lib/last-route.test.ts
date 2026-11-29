import { describe, expect, it } from "vitest";
import { isRestorable, LAST_ROUTE_MAX_AGE_MS, parseLastRoute, restoreTarget } from "./last-route";

describe("isRestorable", () => {
  it("keeps app pages", () => {
    for (const p of ["/cocktails/mai-tai", "/cabinet", "/settings", "/stats?tab=rums", "/shopping#list"]) {
      expect(isRestorable(p)).toBe(true);
    }
  });
  it("skips the home list, sign-in pages, one-time links and other sites", () => {
    for (const p of ["/", "/?q=rum", "/login", "/signup", "/auth/confirm", "/join/abc", "/reset-password", "/welcome", "//evil.com", "https://evil.com/x", ""]) {
      expect(isRestorable(p)).toBe(false);
    }
  });
  it("does not confuse a look-alike prefix", () => {
    expect(isRestorable("/joined-things")).toBe(true);
  });
});

describe("parseLastRoute", () => {
  it("reads a saved entry", () => {
    expect(parseLastRoute(JSON.stringify({ href: "/cabinet", at: 5 }))).toEqual({ href: "/cabinet", at: 5 });
  });
  it("ignores junk", () => {
    for (const raw of [null, "", "nope", "null", "[]", JSON.stringify({ href: 1, at: 2 }), JSON.stringify({ href: "/a" })]) {
      expect(parseLastRoute(raw)).toBeNull();
    }
  });
});

describe("restoreTarget", () => {
  const now = 1_000_000_000;
  const saved = { href: "/cocktails/zombie", at: now - 60_000 };
  it("sends a home-list launch back to the saved page", () => {
    expect(restoreTarget(saved, "/", now)).toBe("/cocktails/zombie");
    expect(restoreTarget(saved, "/?source=homescreen", now)).toBe("/cocktails/zombie");
  });
  it("leaves a launch on another page alone (a shared link, say)", () => {
    expect(restoreTarget(saved, "/cabinet", now)).toBeNull();
  });
  it("forgets stale or odd entries", () => {
    expect(restoreTarget({ ...saved, at: now - LAST_ROUTE_MAX_AGE_MS - 1 }, "/", now)).toBeNull();
    expect(restoreTarget({ ...saved, at: now + 60_000 }, "/", now)).toBeNull();
    expect(restoreTarget({ href: "/login", at: now }, "/", now)).toBeNull();
    expect(restoreTarget(null, "/", now)).toBeNull();
  });
});
