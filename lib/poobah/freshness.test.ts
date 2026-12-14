import { describe, expect, it } from "vitest";
import { STATUS_STALE_DAYS, statusFreshness } from "@/lib/poobah/freshness";

const now = new Date("2026-12-14T15:00:00Z");

describe("statusFreshness", () => {
  it("has nothing to say without a status", () => {
    expect(statusFreshness(null, "2026-12-14", now)).toEqual({ state: "none" });
  });

  it("flags a status older than the newest log entry", () => {
    // Switzer: status Nov 11, log Dec 14.
    expect(statusFreshness("2026-11-11T16:00:00Z", "2026-12-14", now)).toEqual({
      state: "out_of_date",
      reason: "There's a newer log entry than the status.",
    });
  });

  it("doesn't count a log entry from the same Eastern day as newer", () => {
    // 11:30 PM Eastern on Dec 13 is Dec 14 in UTC.
    expect(statusFreshness("2026-12-14T04:30:00Z", "2026-12-13", now)).toEqual({ state: "current" });
  });

  it(`flags a status more than ${STATUS_STALE_DAYS} days old, and not one exactly that old`, () => {
    expect(statusFreshness("2026-11-30T15:00:00Z", null, now)).toEqual({ state: "current" });
    expect(statusFreshness("2026-11-29T15:00:00Z", null, now)).toEqual({
      state: "out_of_date",
      reason: "The status is 15 days old.",
    });
  });
});
