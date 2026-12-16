import { describe, expect, it } from "vitest";
import {
  decodeViewAsCookie,
  encodeViewAsCookie,
  viewAsAllows,
  viewAsExpired,
  viewAsUsableBy,
  type ViewAsCookie,
} from "./view-as";

const NOW = 1_800_000_000_000;
const cookie: ViewAsCookie = {
  token: "token-abc",
  userId: "target-1",
  name: "Elyse",
  viewerId: "admin-1",
  logId: 7,
  expiresAt: NOW + 3_600_000,
};

describe("view-as cookie", () => {
  it("round-trips", () => {
    expect(decodeViewAsCookie(encodeViewAsCookie(cookie))).toEqual(cookie);
    expect(decodeViewAsCookie(encodeViewAsCookie({ ...cookie, logId: null }))?.logId).toBeNull();
  });

  it("rejects anything malformed", () => {
    expect(decodeViewAsCookie(undefined)).toBeNull();
    expect(decodeViewAsCookie("")).toBeNull();
    expect(decodeViewAsCookie("not-base64-json")).toBeNull();
    expect(decodeViewAsCookie(Buffer.from(JSON.stringify({ ...cookie, token: 5 })).toString("base64url"))).toBeNull();
    expect(decodeViewAsCookie(Buffer.from(JSON.stringify({ ...cookie, logId: "7" })).toString("base64url"))).toBeNull();
    const noViewer: Partial<ViewAsCookie> = { ...cookie };
    delete noViewer.viewerId;
    expect(decodeViewAsCookie(Buffer.from(JSON.stringify(noViewer)).toString("base64url"))).toBeNull();
  });
});

describe("viewAsUsableBy", () => {
  it("works only for the admin who started it, before it expires", () => {
    expect(viewAsUsableBy(cookie, "admin-1", NOW)).toBe(true);
    expect(viewAsUsableBy(cookie, "someone-else", NOW)).toBe(false);
    expect(viewAsUsableBy(cookie, null, NOW)).toBe(false);
    expect(viewAsUsableBy(null, "admin-1", NOW)).toBe(false);
  });

  it("ends a minute before the token does", () => {
    expect(viewAsExpired(cookie, cookie.expiresAt - 61_000)).toBe(false);
    expect(viewAsExpired(cookie, cookie.expiresAt - 60_000)).toBe(true);
    expect(viewAsUsableBy(cookie, "admin-1", cookie.expiresAt)).toBe(false);
  });
});

describe("viewAsAllows (read-only)", () => {
  it("lets reading through", () => {
    expect(viewAsAllows("GET", "/clients")).toBe(true);
    expect(viewAsAllows("HEAD", "/api/anything")).toBe(true);
  });

  it("refuses every save", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(viewAsAllows(method, "/clients")).toBe(false);
      expect(viewAsAllows(method, "/api/client-snapshot/picks")).toBe(false);
    }
  });

  it("refuses connecting accounts and scheduled jobs even on GET", () => {
    expect(viewAsAllows("GET", "/api/google/oauth/start")).toBe(false);
    expect(viewAsAllows("GET", "/api/google/oauth/callback")).toBe(false);
    expect(viewAsAllows("GET", "/api/basecamp/oauth/callback")).toBe(false);
    expect(viewAsAllows("GET", "/api/cron/routines")).toBe(false);
  });

  it("still allows stopping the view and signing in or out", () => {
    expect(viewAsAllows("DELETE", "/api/view-as")).toBe(true);
    expect(viewAsAllows("POST", "/api/view-as")).toBe(true);
    expect(viewAsAllows("POST", "/auth/signout")).toBe(true);
    expect(viewAsAllows("POST", "/api/view-as-other")).toBe(false);
  });
});
